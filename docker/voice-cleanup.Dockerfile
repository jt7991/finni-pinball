FROM python:3.13-alpine
WORKDIR /app/scripts
COPY scripts/serve-browser.py scripts/voice-ai.py scripts/voice-cleanup-server.py ./
CMD ["python", "voice-cleanup-server.py"]
