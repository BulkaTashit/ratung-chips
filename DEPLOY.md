# Deployment

Clone repository, create `.env` with `ADMIN_PASSWORD` set to a strong random password, then run `docker compose up -d --build`.

The service binds to localhost:8087. Check port availability first. Use an existing HTTPS reverse proxy or SSH tunnel (`ssh -L 8087:127.0.0.1:8087 user@server`). Open http://localhost:8087 through the tunnel. Login: admin. Never expose Basic Auth over plain public HTTP.

SQLite persists in the named volume. Do not run `docker compose down -v` unless you intend to delete data. Rules are locked while roster exists. Finish and reconcile each table before clearing the roster. Save final ratings externally before clearing; there is no historical archive or MONS integration yet.
