import base64
import json

import nacl.signing
import pytest
from fastapi.testclient import TestClient

import app as web_app

SAMPLE_FP = "6ED51BC44DFC5A256A67A3466CCF75DD74EE773D5BB70F080D658D8AFEB8AE2C"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db_file = tmp_path / "test_licenses.db"
    monkeypatch.setenv("LICENSE_DB_PATH", str(db_file))
    monkeypatch.setenv("ENABLE_HISTORY", "true")
    monkeypatch.delenv("LICENSE_PRIVATE_KEY_HEX", raising=False)
    monkeypatch.delenv("LICENSE_PRIVATE_KEY_FILE", raising=False)
    with TestClient(web_app.app) as c:
        yield c


def test_status_reports_test_key_and_history(client):
    resp = client.get("/api/status")
    assert resp.status_code == 200
    data = resp.json()
    assert data["is_test_key"] is True
    assert data["history_enabled"] is True
    assert len(data["public_key_hex"]) == 64


def test_create_license_normalizes_fingerprint_and_verifies_signature(client):
    sk = nacl.signing.SigningKey.generate()
    # Use a real key via env var
    import os
    os.environ["LICENSE_PRIVATE_KEY_HEX"] = sk.encode().hex()
    try:
        resp = client.post(
            "/api/licenses",
            json={
                "holder": "  Acme Corp  ",
                "fingerprint": f"  {SAMPLE_FP}  ",
                "days": 90,
            },
        )
    finally:
        os.environ.pop("LICENSE_PRIVATE_KEY_HEX", None)

    assert resp.status_code == 200
    body = resp.json()
    assert body["is_test_key"] is False
    assert body["filename"] == "Acme-Corp-6ed51bc4.lic"
    lic = body["license"]
    assert lic["holder"] == "Acme Corp"
    assert lic["fingerprint"] == SAMPLE_FP.lower()

    payload = f"{lic['holder']}|{lic['fingerprint']}|{lic['expires']}".encode()
    sig = base64.b64decode(lic["signature"])
    sk.verify_key.verify(payload, sig)


def test_create_license_rejects_invalid_fingerprint(client):
    resp = client.post(
        "/api/licenses",
        json={"holder": "Acme", "fingerprint": "not-a-sha256", "days": 30},
    )
    assert resp.status_code == 422


def test_history_list_search_and_download(client):
    r1 = client.post(
        "/api/licenses",
        json={"holder": "Alpha NAS", "fingerprint": SAMPLE_FP, "days": 30},
    )
    assert r1.status_code == 200
    r2 = client.post(
        "/api/licenses",
        json={
            "holder": "Beta Storage",
            "fingerprint": "a" * 64,
            "expires": "2027-06-01T00:00:00+00:00",
        },
    )
    assert r2.status_code == 200
    beta_id = r2.json()["id"]

    listed = client.get("/api/licenses", params={"q": "beta"}).json()
    assert listed["enabled"] is True
    assert len(listed["items"]) == 1
    assert listed["items"][0]["holder"] == "Beta Storage"

    dl = client.get(f"/api/licenses/{beta_id}/download")
    assert dl.status_code == 200
    assert 'filename="Beta-Storage-aaaaaaaa.lic"' in dl.headers["content-disposition"]
    parsed = json.loads(dl.text)
    assert parsed["expires"] == "2027-06-01T00:00:00+00:00"


def test_stateless_mode_disables_history(tmp_path, monkeypatch):
    monkeypatch.setenv("ENABLE_HISTORY", "false")
    monkeypatch.setenv("LICENSE_DB_PATH", str(tmp_path / "unused.db"))
    with TestClient(web_app.app) as c:
        res = c.post(
            "/api/licenses",
            json={"holder": "Stateless Co", "fingerprint": SAMPLE_FP, "days": 30},
        )
        assert res.status_code == 200
        assert res.json()["id"] is None
        hist = c.get("/api/licenses").json()
        assert hist == {"enabled": False, "items": []}


def test_frontend_assets_served(client):
    assert client.get("/").status_code == 200
    assert client.get("/static/styles.css").status_code == 200
    assert client.get("/static/app.js").status_code == 200
