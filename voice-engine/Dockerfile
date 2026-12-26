# The speech worker. It has no published port: only the CRM container reaches it.
FROM python:3.12-slim
RUN useradd --create-home engine
WORKDIR /engine
COPY requirements.txt .
RUN pip install --no-cache-dir --no-deps -r requirements.txt
COPY *.py ./
USER engine
ENV ENGINE_MODELS=/models PYTHONUNBUFFERED=1
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s CMD ["python", "-c", "import os,urllib.request as u; u.urlopen(u.Request('http://127.0.0.1:8765/health', headers={'Authorization': 'Bearer ' + os.environ['ENGINE_TOKEN']}), timeout=4)"]
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8765", "--timeout-graceful-shutdown", "20"]
