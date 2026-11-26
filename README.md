# IntegralStor License Portal

Internal web portal and CLI tool for issuing Ed25519-signed `.lic` files from NAS hardware fingerprints.

## Setup

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

## Running the Web Portal

Development (uses the insecure RFC test key and shows a warning banner in the UI):

```bash
.venv/bin/uvicorn app:app --reload --port 8000
```

Production (supply your own Ed25519 private key):

```bash
export LICENSE_PRIVATE_KEY_HEX="<your-64-hex-private-key>"
# or: export LICENSE_PRIVATE_KEY_FILE="/path/to/private.key"
.venv/bin/uvicorn app:app --host 127.0.0.1 --port 8000
```

### Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `LICENSE_PRIVATE_KEY_HEX` | *(none)* | Ed25519 private key hex. Falls back to RFC test key if unset. |
| `LICENSE_PRIVATE_KEY_FILE` | *(none)* | Path to file containing the Ed25519 private key hex. |
| `ENABLE_HISTORY` | `true` | Set to `false` for stateless mode (no SQLite DB writes/history). |
| `LICENSE_DB_PATH` | `licenses.db` | SQLite database file path when history is enabled. |

## CLI Usage

The original CLI in `license_tool.py` remains unchanged:

```bash
.venv/bin/python license_tool.py --genkeypair
.venv/bin/python license_tool.py --holder "Acme Corp" --fingerprint <64-hex> --days 365
```

## Tests

```bash
.venv/bin/pytest -v test_app.py
```
