FROM python:3.13-alpine
WORKDIR /app/scripts
COPY scripts/serve-browser.py scripts/voice-ai.py scripts/voice-cleanup-server.py scripts/voice-cast.json scripts/voice-cast.py ./
ENV VOICE_DEMO_DIR=/usage/demos
CMD ["python", "voice-cleanup-server.py"]
