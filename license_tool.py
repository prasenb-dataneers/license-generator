#!/usr/bin/env python3
"""
license_tool.py  (keygen)  --  issue a signed IntegralStor license (.lic).

Signs  "holder|fingerprint|expires"  with an Ed25519 private key. The matching
public key is embedded in the binary (PUBLIC_KEY_HEX in middleware/license.py
and manage.py) and used to verify the license at runtime.

Examples:
    # fresh keypair (do this ONCE for production; keep the private key secret)
    python3 license_tool.py --genkeypair

    # issue for a specific machine, explicit expiry date
    LICENSE_PRIVATE_KEY_HEX=<hex> python3 license_tool.py \
        --holder "Acme Corp" \
        --fingerprint 6ed51bc4...ae2c \
        --expires 2027-01-31T00:00:00+00:00 \
        --output license.lic

    # issue for N days from now
    python3 license_tool.py --fingerprint 6ed51bc4...ae2c --days 365
"""
import os
import re
import sys
import json
import base64
import argparse
import datetime

import nacl.signing

_SHA256_HEX_RE = re.compile(r"^[0-9a-f]{64}$")

# !!! INSECURE DEFAULT !!!
# This is the well-known RFC 8032 Ed25519 TEST private key. It is public, so any
# license signed with it can be FORGED. For production:
#   1) run  --genkeypair  to make your own keypair,
#   2) keep the PRIVATE key secret (pass via the LICENSE_PRIVATE_KEY_HEX env var
#      or --private-key-file), and
#   3) embed the matching PUBLIC key as PUBLIC_KEY_HEX in middleware/license.py
#      and manage.py, then rebuild the binary.
_RFC_TEST_PRIVATE_KEY_HEX = "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"

DEFAULT_HOLDER = "Integralstor"
DEFAULT_FINGERPRINT = "6ed51bc44dfc5a256a67a3466ccf75dd74ee773d5bb70f080d658d8afeb8ae2c"


def load_signing_key(private_key_file=None):
    """Return (SigningKey, is_insecure_test_key)."""
    hex_key = None
    key_file = private_key_file or os.environ.get("LICENSE_PRIVATE_KEY_FILE")
    if key_file:
        with open(key_file) as f:
            hex_key = f.read().strip()
    elif os.environ.get("LICENSE_PRIVATE_KEY_HEX"):
        hex_key = os.environ["LICENSE_PRIVATE_KEY_HEX"].strip()

    if hex_key:
        return nacl.signing.SigningKey(bytes.fromhex(hex_key)), False
    return nacl.signing.SigningKey(bytes.fromhex(_RFC_TEST_PRIVATE_KEY_HEX)), True


def normalize_fingerprint(fingerprint: str) -> str:
    """Trim, lowercase, and validate a 64-char SHA-256 hex fingerprint."""
    normalized = (fingerprint or "").strip().lower()
    if not _SHA256_HEX_RE.match(normalized):
        raise ValueError(
            "Fingerprint must be a 64-character SHA-256 hex string (0-9, a-f)."
        )
    return normalized


def resolve_expiry(expires, days):
    """Compute the tz-aware expiry datetime (microseconds stripped)."""
    if expires:
        dt = datetime.datetime.fromisoformat(expires)
        if dt.tzinfo is None:                       # assume UTC if no offset given
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        return dt.replace(microsecond=0)
    n = days if days is not None else 30
    return (datetime.datetime.now(datetime.timezone.utc)
            + datetime.timedelta(days=n)).replace(microsecond=0)


def build_license_data(
    holder: str,
    fingerprint: str,
    expires_dt: datetime.datetime,
    signing_key: nacl.signing.SigningKey,
) -> tuple[dict[str, str], str]:
    """Build and sign the license payload, returning (license_dict, payload_str)."""
    expires = expires_dt.isoformat()
    payload = f"{holder}|{fingerprint}|{expires}"
    signature = signing_key.sign(payload.encode()).signature

    license_data = {
        "holder": holder,
        "fingerprint": fingerprint,
        "expires": expires,
        "signature": base64.b64encode(signature).decode(),
    }
    return license_data, payload


def create_license(holder, fingerprint, expires_dt, output_file, signing_key):
    license_data, payload = build_license_data(holder, fingerprint, expires_dt, signing_key)
    with open(output_file, "w") as f:
        json.dump(license_data, f, indent=2)

    print("Signing payload :", payload)
    print("Public key hex  :", signing_key.verify_key.encode().hex())
    print(f"License written to {output_file} (expires {license_data['expires']})")


def main():
    p = argparse.ArgumentParser(description="Issue a signed IntegralStor license (.lic).")
    p.add_argument("--holder", default=DEFAULT_HOLDER, help="license holder / scope")
    p.add_argument("--fingerprint", default=DEFAULT_FINGERPRINT,
                   help="target machine hardware fingerprint (SHA-256 hex)")
    grp = p.add_mutually_exclusive_group()
    grp.add_argument("--days", type=int,
                     help="validity in days from now (default 30 if --expires omitted). "
                          "Use a negative value to create an already-expired license for testing.")
    grp.add_argument("--expires",
                     help="explicit expiry, ISO 8601, e.g. 2026-10-12T14:10:05+00:00")
    p.add_argument("--output", default="license.lic", help="output path (default license.lic)")
    p.add_argument("--private-key-file", help="file containing the Ed25519 private key hex")
    p.add_argument("--genkeypair", action="store_true",
                   help="generate a fresh Ed25519 keypair, print it, and exit")
    args = p.parse_args()

    if args.genkeypair:
        sk = nacl.signing.SigningKey.generate()
        print("PRIVATE key hex (KEEP SECRET)      :", sk.encode().hex())
        print("PUBLIC  key hex (embed in binary)  :", sk.verify_key.encode().hex())
        print("\nNext: set LICENSE_PRIVATE_KEY_HEX to the private key, and put the")
        print("public key in PUBLIC_KEY_HEX (middleware/license.py and manage.py).")
        return

    signing_key, is_test = load_signing_key(args.private_key_file)
    if is_test:
        print("WARNING: signing with the INSECURE RFC test private key -- licenses can be",
              file=sys.stderr)
        print("         forged. Run --genkeypair and set LICENSE_PRIVATE_KEY_HEX for production.",
              file=sys.stderr)

    expires_dt = resolve_expiry(args.expires, args.days)
    create_license(args.holder, args.fingerprint, expires_dt, args.output, signing_key)


if __name__ == "__main__":
    main()
