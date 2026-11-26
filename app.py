"""FastAPI web portal for issuing IntegralStor licenses."""
import json
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import license_tool
import storage

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

load_dotenv(BASE_DIR / ".env")


def _history_enabled() -> bool:
    val = os.environ.get("ENABLE_HISTORY", "true").strip().lower()
    return val not in {"0", "false", "no", "off"}


def _db_path() -> str:
    return os.environ.get("LICENSE_DB_PATH", str(BASE_DIR / "licenses.db"))


def make_download_filename(holder: str, fingerprint: str) -> str:
    """Build a filesystem-safe .lic filename from holder and fingerprint prefix."""
    slug = re.sub(r"[^a-zA-Z0-9._-]+", "-", holder.strip()).strip("-.")
    if not slug:
        slug = "license"
    return f"{slug[:48]}-{fingerprint[:8]}.lic"


def _record_to_license_json(row: dict) -> dict:
    return {
        "holder": row["holder"],
        "fingerprint": row["fingerprint"],
        "expires": row["expires"],
        "signature": row["signature"],
    }


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if _history_enabled():
        storage.init_db(_db_path())
    yield


app = FastAPI(title="IntegralStor License Portal", lifespan=lifespan)

if STATIC_DIR.is_dir():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class CreateLicenseRequest(BaseModel):
    holder: str = Field(..., min_length=1, max_length=200)
    fingerprint: str = Field(..., min_length=1)
    days: Optional[int] = None
    expires: Optional[str] = None


@app.get("/")
def index():
    index_file = STATIC_DIR / "index.html"
    if not index_file.is_file():
        raise HTTPException(status_code=404, detail="Frontend not found")
    return FileResponse(str(index_file))


@app.get("/api/status")
def get_status():
    signing_key, is_test_key = license_tool.load_signing_key()
    return {
        "is_test_key": is_test_key,
        "public_key_hex": signing_key.verify_key.encode().hex(),
        "history_enabled": _history_enabled(),
    }


@app.post("/api/licenses")
def create_license_endpoint(req: CreateLicenseRequest):
    holder = req.holder.strip()
    if not holder:
        raise HTTPException(status_code=422, detail="Holder name cannot be blank.")

    try:
        fingerprint = license_tool.normalize_fingerprint(req.fingerprint)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if req.expires and req.days is not None:
        raise HTTPException(
            status_code=422,
            detail="Provide either 'days' or 'expires', not both.",
        )

    try:
        expires_dt = license_tool.resolve_expiry(req.expires, req.days)
    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid expiry date format: {exc}",
        ) from exc

    signing_key, is_test_key = license_tool.load_signing_key()
    public_key_hex = signing_key.verify_key.encode().hex()
    license_data, _payload = license_tool.build_license_data(
        holder, fingerprint, expires_dt, signing_key
    )

    record_id = None
    created_at = None
    if _history_enabled():
        db_path = _db_path()
        storage.init_db(db_path)
        saved = storage.save_license(db_path, license_data, public_key_hex, is_test_key)
        record_id = saved["id"]
        created_at = saved["created_at"]

    return {
        "id": record_id,
        "filename": make_download_filename(holder, fingerprint),
        "license": license_data,
        "public_key_hex": public_key_hex,
        "is_test_key": is_test_key,
        "created_at": created_at,
    }


@app.get("/api/licenses")
def list_licenses_endpoint(q: str = Query(default="", max_length=200)):
    if not _history_enabled():
        return {"enabled": False, "items": []}

    db_path = _db_path()
    storage.init_db(db_path)
    rows = storage.list_licenses(db_path, query=q)
    items = []
    for row in rows:
        items.append(
            {
                "id": row["id"],
                "holder": row["holder"],
                "fingerprint": row["fingerprint"],
                "expires": row["expires"],
                "created_at": row["created_at"],
                "is_test_key": bool(row["is_test_key"]),
                "filename": make_download_filename(row["holder"], row["fingerprint"]),
                "license": _record_to_license_json(row),
            }
        )
    return {"enabled": True, "items": items}


@app.get("/api/licenses/{license_id}/download")
def download_license_endpoint(license_id: int):
    if not _history_enabled():
        raise HTTPException(status_code=404, detail="License history is disabled.")

    db_path = _db_path()
    storage.init_db(db_path)
    row = storage.get_license(db_path, license_id)
    if not row:
        raise HTTPException(status_code=404, detail="License not found.")

    filename = make_download_filename(row["holder"], row["fingerprint"])
    content = json.dumps(_record_to_license_json(row), indent=2)
    return Response(
        content=content,
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
