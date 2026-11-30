"""ElevenLabs recording-enhancement bridge. Credentials stay in memory."""
import base64
import io
import json
import math
import time
import os
import re
import runpy
import secrets
import sqlite3
from pathlib import Path
import subprocess
import threading
import urllib.error
import urllib.request
import wave

MIN_ISOLATION_SECONDS = 6
MAX_AUDIO = 4_000_000
ENHANCEMENT_LOCK = threading.Lock()


class VoiceAIError(Exception):
    def __init__(self, message, status=503):
        super().__init__(message)
        self.status = status


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        return None


def retrieve_key():
    key = os.environ.get('ELEVENLABS_API_KEY', '').strip()
    if key:
        return key
    if os.environ.get('VOICE_CLEANUP_HOSTED'):
        raise VoiceAIError('Set ELEVENLABS_API_KEY on the cleanup service to enable ElevenLabs.')
    secret_id = os.environ.get('ELEVENLABS_BWS_SECRET_ID')
    command = ['bws', 'secret', 'get', secret_id] if secret_id else ['bws', 'secret', 'list']
    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=30)
        if result.returncode:
            raise VoiceAIError('Secrets Manager lookup failed. Start the local server from a shell with bws authenticated.')
        payload = json.loads(result.stdout)
        matches = [payload] if secret_id else [entry for entry in payload if entry.get('key') == os.environ.get('ELEVENLABS_BWS_SECRET_NAME', 'Elevenlabs')]
        if len(matches) != 1 or not isinstance(matches[0].get('value'), str) or not matches[0]['value'].strip():
            raise VoiceAIError('Expected one Elevenlabs secret. Configure ELEVENLABS_BWS_SECRET_ID or ELEVENLABS_BWS_SECRET_NAME on the local server.')
        return matches[0]['value'].strip()
    except (OSError, subprocess.TimeoutExpired, ValueError, TypeError, AttributeError):
        raise VoiceAIError('Secrets Manager is unavailable or unauthenticated. Check the local bws setup; raw output is withheld.') from None


def api_request(path, key, body=None, content_type=None):
    headers = {'xi-api-key': key}
    if content_type:
        headers['Content-Type'] = content_type
    request = urllib.request.Request('https://api.elevenlabs.io' + path, data=body, headers=headers)
    try:
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=180 if body is not None else 30) as response:
            data = response.read(8_000_001)
            if len(data) > 8_000_000:
                raise VoiceAIError('ElevenLabs returned an oversized result. Check usage before trying again.', 502)
            return data, response.headers
    except urllib.error.HTTPError as error:
        # Surface only the structured provider error, with credentials redacted.
        reason = ''
        try:
            payload = json.loads(error.read(16_000))
            detail = payload.get('detail', {}) if isinstance(payload, dict) else {}
            if isinstance(detail, dict):
                message = detail.get('message')
                if isinstance(message, str):
                    reason = ' '.join(message.replace(key, '[redacted]').split())[:500]
        except (OSError, ValueError, TypeError):
            pass
        if not reason:
            reason = {
                400: 'The recording or request was rejected.',
                401: 'Check the ElevenLabs API key.',
                403: 'Check the API key permissions and access to the selected voice.',
                429: 'The account is rate limited or has insufficient quota.',
            }.get(error.code, 'The provider could not complete cleanup.')
        raise VoiceAIError(f'ElevenLabs returned HTTP {error.code}. {reason} No retry was made.', 502) from None
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        message = 'ElevenLabs could not be reached.'
        if body is not None:
            message += ' The enhancement may have been billed. Check ElevenLabs history before retrying.'
        raise VoiceAIError(message, 502) from None


library = runpy.run_path(str(Path(__file__).with_name('voice-cast.py')))
CAST = library['CAST']
VARIANTS = {
    'mascot': ('Pinball mascot', 'Make this a playful arcade mascot with quick, springy delivery and clear consonants.'),
    'ringmaster': ('Jackpot ringmaster', 'Make this a theatrical carnival ringmaster with rounded vowels and a triumphant jackpot announcement.'),
}
REMIX_SCRIPT = 'Step right up to the pinball party! The lights are flashing, the spinner is ready, and one more shot will start the jackpot celebration.'


def state_path():
    path = Path(os.environ.get('VOICE_USAGE_DB', '/usage/cleanup.sqlite3') if os.environ.get('VOICE_CLEANUP_HOSTED') else library['DEMOS'] / 'variants.sqlite3')
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def reserve(member, seconds):
    now = int(time.time())
    seconds = math.ceil(seconds)
    with sqlite3.connect(state_path()) as db:
        db.execute('CREATE TABLE IF NOT EXISTS usage (member TEXT, started INTEGER, seconds INTEGER)')
        db.execute('BEGIN IMMEDIATE')
        db.execute('DELETE FROM usage WHERE started <= ?', (now - 86400,))
        personal, last = db.execute('SELECT COALESCE(SUM(seconds),0), MAX(started) FROM usage WHERE member=?', (member,)).fetchone()
        total, = db.execute('SELECT COALESCE(SUM(seconds),0) FROM usage').fetchone()
        if last is not None and now - last < 60:
            raise VoiceAIError('Wait one minute between ElevenLabs requests. No request was sent.', 429)
        if personal + seconds > 60 or total + seconds > 300:
            raise VoiceAIError('ElevenLabs allowance reached for the last 24 hours. No request was sent.', 429)
        db.execute('INSERT INTO usage VALUES (?, ?, ?)', (member, now, seconds))


def remix_db():
    db = sqlite3.connect(state_path())
    db.execute('CREATE TABLE IF NOT EXISTS variants (role TEXT PRIMARY KEY, voice TEXT UNIQUE, demo BLOB NOT NULL)')
    return db


def catalog():
    with remix_db() as db:
        saved = db.execute('SELECT role, voice FROM variants').fetchall()
    return [{'id': voice, 'name': item['name']} for voice, item in CAST.items()] + [
        {'id': voice, 'name': VARIANTS[role][0]} for role, voice in saved]


def demo(voice):
    if voice in CAST:
        try:
            return (library['DEMOS'] / (voice + '.mp3')).read_bytes()
        except FileNotFoundError:
            raise VoiceAIError('Character demo is unavailable on this server.')
    with remix_db() as db:
        row = db.execute('SELECT demo FROM variants WHERE voice=?', (voice,)).fetchone()
    if not row:
        raise VoiceAIError('Unknown character.', 404)
    return row[0]


def options():
    info = {'enabled': True, 'provider': 'elevenlabs', 'tool': 'audio_isolation', 'price_per_minute': .12,
            'minimum_seconds': MIN_ISOLATION_SECONDS, 'cast': catalog(), 'remixes': {},
            'remix_configured': bool(os.environ.get('ELEVENLABS_REMIX_SOURCE_ID'))}
    try:
        retrieve_key()
    except VoiceAIError as error:
        info.update(enabled=False, message=str(error))
    if os.environ.get('ELEVENLABS_REMIX_SOURCE_ID'):
        with remix_db() as db:
            saved = {row[0] for row in db.execute('SELECT role FROM variants')}
        info['remixes'] = {role: v[0] for role, v in VARIANTS.items() if role not in saved}
    return info


def remix(role, reserve):
    source = os.environ.get('ELEVENLABS_REMIX_SOURCE_ID', '')
    if role not in VARIANTS or not re.fullmatch(r'[a-zA-Z0-9]{20}', source):
        raise VoiceAIError('Configure an eligible character profile for remixing.', 400)
    if not ENHANCEMENT_LOCK.acquire(False):
        raise VoiceAIError('Another voice request is running.', 409)
    try:
        with remix_db() as db:
            if db.execute('SELECT 1 FROM variants WHERE role=?', (role,)).fetchone():
                return
            name, description = VARIANTS[role]
            key = retrieve_key()
            if reserve:
                reserve(60)
            def post(path, fields):
                return json.loads(api_request(path, key, json.dumps(fields).encode(), 'application/json')[0])
            preview = post('/v1/text-to-voice/' + source + '/remix', {
                'voice_description': description, 'text': REMIX_SCRIPT})['previews'][0]
            audio = base64.b64decode(preview['audio_base_64'], validate=True)
            if not audio:
                raise VoiceAIError('The remix returned no audio.', 502)
            voice = post('/v1/text-to-voice', {'voice_name': name, 'voice_description': description,
                'generated_voice_id': preview['generated_voice_id']})['voice_id']
            db.execute('INSERT INTO variants VALUES (?, ?, ?)', (role, voice, audio))
    except (ValueError, KeyError, IndexError, TypeError):
        raise VoiceAIError('ElevenLabs returned an incomplete remix. Check usage before retrying.', 502) from None
    finally:
        ENHANCEMENT_LOCK.release()


def enhance(audio, reserve=None, character=None):
    if character is not None and character not in {item['id'] for item in catalog()}:
        raise VoiceAIError('Choose a character from the studio cast.', 400)
    if len(audio) > MAX_AUDIO:
        raise VoiceAIError('Use a recording under 30 seconds and 4 MB.', 413)
    try:
        with wave.open(io.BytesIO(audio), 'rb') as wav:
            if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth(), wav.getcomptype()) != (32000, 2, 2, 'NONE'):
                raise ValueError()
            frames = wav.getnframes()
            samples = wav.readframes(frames)
            if not 0 < frames <= 32000 * 30.1 or len(samples) != frames * 4:
                raise ValueError()
    except (wave.Error, EOFError, ValueError):
        raise VoiceAIError('Use a complete 32 kHz stereo 16-bit WAV of 30 seconds or less. Record or upload a new take in the studio.', 400) from None
    # Give short takes headroom over the five-second cutoff. Trailing silence
    # keeps the speech aligned so the browser can crop back to the take length.
    padding_frames = max(0, 32000 * MIN_ISOLATION_SECONDS - frames)
    if padding_frames and character is None:
        padded = io.BytesIO()
        with wave.open(padded, 'wb') as wav:
            wav.setparams((2, 2, 32000, 0, 'NONE', 'not compressed'))
            wav.writeframes(samples + bytes(padding_frames * 4))
        audio = padded.getvalue()
    if not ENHANCEMENT_LOCK.acquire(blocking=False):
        raise VoiceAIError('An enhancement is already running. Wait for it to finish; no additional request was sent.', 409)
    try:
        key = retrieve_key()
        boundary = 'finni-' + secrets.token_hex(16)
        parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="file_format"\r\n\r\nother\r\n'.encode()]
        if character:
            parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="model_id"\r\n\r\neleven_multilingual_sts_v2\r\n'.encode()]
        parts.extend([f'--{boundary}\r\nContent-Disposition: form-data; name="audio"; filename="take.wav"\r\nContent-Type: audio/wav\r\n\r\n'.encode(), audio, f'\r\n--{boundary}--\r\n'.encode()])
        if reserve:
            reserve(max(frames / 32000, MIN_ISOLATION_SECONDS))
        path = '/v1/voice-changer/' + character if character else '/v1/audio-isolation'
        data, headers = api_request(path, key, b''.join(parts), f'multipart/form-data; boundary={boundary}')
        if not data or not headers.get('Content-Type', '').lower().startswith('audio/'):
            raise VoiceAIError('ElevenLabs returned no usable audio. Check usage before trying again.', 502)
        return data, headers.get('Content-Type').split(';')[0]
    finally:
        ENHANCEMENT_LOCK.release()
