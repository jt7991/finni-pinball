"""Serve paid cleanup on the private Compose network."""
import json
import os
import runpy
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
studio = runpy.run_path(str(HERE / 'serve-browser.py'))
ai = runpy.run_path(str(HERE / 'voice-ai.py'))
VoiceAIError = ai['VoiceAIError']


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


class Cleanup(studio['Handler']):
    voice_ai_enabled = True
    voice_ai = ai

    def authorize_cleanup(self):
        self.member = contributor(self.headers.get('Authorization'))

    def reserve_cleanup(self, seconds):
        ai['reserve'](self.member, seconds)

    do_GET = do_POST = studio['Handler'].voice_ai_api

    def do_HEAD(self):
        self.send_error(405)


if __name__ == '__main__':
    threading.Thread(target=ai['library']['prepare'], daemon=True).start()
    ThreadingHTTPServer(('0.0.0.0', 8080), Cleanup).serve_forever()
