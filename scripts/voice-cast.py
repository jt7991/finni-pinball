"""Stage the cast's existing Voice Library demos. Uses no ElevenLabs API."""
import json
import os
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
CAST = json.loads((HERE / 'voice-cast.json').read_text())
DEMOS = Path(os.environ.get('VOICE_DEMO_DIR', HERE.parent / '.work/voice-demos'))


def prepare():
    DEMOS.mkdir(parents=True, exist_ok=True)
    for voice, entry in CAST.items():
        target = DEMOS / (voice + '.mp3')
        if target.exists():
            continue
        with urllib.request.urlopen(entry['sample'], timeout=30) as response:
            data = response.read(4_000_001)
        if not 100 < len(data) <= 4_000_000:
            raise ValueError('Invalid voice demo: ' + entry['name'])
        temporary = target.with_suffix('.tmp')
        temporary.write_bytes(data)
        temporary.replace(target)


if __name__ == '__main__':
    prepare()
