"""Serve paid cleanup on the private Compose network."""
import json
import math
import os
import runpy
import sqlite3
import time
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
studio = runpy.run_path(str(HERE / 'serve-browser.py'))
ai = runpy.run_path(str(HERE / 'voice-ai.py'))
VoiceAIError = ai['VoiceAIError']
DB = os.environ.get('VOICE_USAGE_DB', '/usage/cleanup.sqlite3')
DAY = 86400


def contributor(token):
    if not token:
        raise VoiceAIError('Sign in to Voice Studio to use cleanup.', 401)
    request = urllib.request.Request(
        os.environ.get('POCKETBASE_URL', 'http://pocketbase:8090') + '/api/collections/voice_team/auth-refresh',
        data=b'', headers={'Authorization': token})
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            member = json.load(response)['record']
            if member['collectionName'] == 'voice_team':
                return member['id']
    except urllib.error.HTTPError as error:
        if error.code not in (401, 403):
            raise VoiceAIError('Studio sign-in verification is unavailable.') from None
    except (OSError, KeyError, ValueError):
        raise VoiceAIError('Studio sign-in verification is unavailable.') from None
    raise VoiceAIError('Sign in to Voice Studio again to use cleanup.', 401)


def reserve(member, seconds):
    now = int(time.time())
    seconds = math.ceil(seconds)
    with sqlite3.connect(DB) as db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('DELETE FROM usage WHERE started <= ?', (now - DAY,))
        personal, last = db.execute('SELECT COALESCE(SUM(seconds),0), MAX(started) FROM usage WHERE member=?', (member,)).fetchone()
        total, = db.execute('SELECT COALESCE(SUM(seconds),0) FROM usage').fetchone()
        if last is not None and now - last < 60:
            raise VoiceAIError('Wait one minute between cleanups. No request was sent.', 429)
        if personal + seconds > 60 or total + seconds > 300:
            raise VoiceAIError('Cleanup allowance reached for the last 24 hours. No request was sent.', 429)
        db.execute('INSERT INTO usage VALUES (?, ?, ?)', (member, now, seconds))


class Cleanup(studio['Handler']):
    voice_ai_enabled = True
    voice_ai = ai

    def authorize_cleanup(self):
        self.member = contributor(self.headers.get('Authorization'))

    def reserve_cleanup(self, seconds):
        reserve(self.member, seconds)

    do_GET = do_POST = studio['Handler'].voice_ai_api

    def do_HEAD(self):
        self.send_error(405)


if __name__ == '__main__':
    with sqlite3.connect(DB) as db:
        db.execute('CREATE TABLE IF NOT EXISTS usage (member TEXT, started INTEGER, seconds INTEGER)')
    ThreadingHTTPServer(('0.0.0.0', 8080), Cleanup).serve_forever()
