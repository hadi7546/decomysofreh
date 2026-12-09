# Deploy: decomysofreh.ir

Runs on 185.58.243.35 in Docker, bound to 127.0.0.1:3747, behind the host nginx.
Primary domain: decomysofreh.ir (Cloudflare proxied, SSL Full strict). sofreh.okcomp.ir redirects to it with a 301.
TLS to origin: Cloudflare Origin CA cert for decomysofreh.ir and *.decomysofreh.ir at /home/hadi/certs/decomysofreh.ir/ (expires 2041-12-05).

## Build on the box, never on the server

The server has 1 CPU and 4 GB RAM, and building there slows down the live sites. Build the linux/amd64 image on the box, ship it, and only load and start it on the server. docker-compose.yml has no build section, so compose cannot build on the server.

On the box (podman):

    cd /workspace/yalda-sofreh
    podman build --platform linux/amd64 -t yalda-sofreh:latest .
    podman save yalda-sofreh:latest | gzip | ssh hadi@185.58.243.35 'gunzip | docker load'

On the server (no build, keeps the data volume):

    cd ~/yalda-sofreh
    docker compose up -d
    curl -sI http://127.0.0.1:3747/

Then clear build leftovers on the server, without touching other projects' images or volumes:

    docker builder prune -af
    docker image prune -f

Data lives in the sofreh-data volume (SQLite and uploads). Never run docker compose down -v unless a wipe is intended.
Kill switch: put sofreh ids in HIDDEN_SOFREHS in docker-compose.yml, then docker compose up -d.
Analytics: CF_BEACON_TOKEN in ~/yalda-sofreh/.env (Cloudflare Web Analytics site for decomysofreh.ir). Empty disables the beacon.

Host nginx config lives on the server in /etc/nginx/sites-available (not in this repo).
