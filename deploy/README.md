# Hosting kanapanel.com

The website and API run as one container, with a second container for the Cloudflare tunnel. No port is
opened on the server. The tunnel sends `kanapanel.com` to `http://app:3000`; Cloudflare redirects
`www.kanapanel.com` to it.

## Files on the server

Everything is in `~/website-ops/kanapanel-web/`:

| Path | Contents |
|---|---|
| `compose.yaml` | Copy of this folder's file |
| `.env` | `KANAPANEL_TAG`, the image version to run |
| `app.env` | `GEMINI_API_KEY`, `ADMIN_EMAILS`, `APP_URL`, `ALLOWED_ORIGINS` (mode 600) |
| `tunnel.env` | `TUNNEL_TOKEN` (mode 600) |
| `data/` | Uploaded comics, conversion counts, caches and the upload secret. Owned by user ID 1000 |

Never commit the two secret files. Back up `data/`. If `data/private/upload-secret` is lost, new uploads get
different addresses and people can no longer delete their old ones.

## Release a new version

The server is short of memory, so build elsewhere and copy the image:

```bash
tag=$(git rev-parse --short HEAD)
docker build -t kanapanel-web:$tag .
docker save kanapanel-web:$tag | gzip | ssh SERVER 'gunzip | docker load'
ssh SERVER "cd ~/website-ops/kanapanel-web && echo KANAPANEL_TAG=$tag > .env && docker compose up -d"
curl -fsS https://kanapanel.com/api/health
```

To go back, put the earlier tag in `.env` and run `docker compose up -d` again.
