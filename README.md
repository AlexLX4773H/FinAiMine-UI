# finaimine-ui - Windows PowerShell

## Configure Docker Desktop for Linux containers - run from FinAiMine-UI

```powershell
if (!(Test-Path deploy/.env)) { Copy-Item deploy/.env.example deploy/.env }
# Local defaults
# DATA_URL=http://host.docker.internal:8090
# AI_URL=http://host.docker.internal:8000
# UI_PORT=5173
# Separate LAN hosts
# DATA_URL=http://192.168.1.10:8090
# AI_URL=http://192.168.1.20:8000
# On finaimine-data set JOBRUNNER_RETURN_ORIGINS and on finaimine-ai set UI_ORIGINS
# to http://localhost:5173,http://192.168.1.30:5173 using your actual UI host and port.
Start-Process notepad.exe -ArgumentList deploy/.env -Wait
docker compose -f deploy/docker-compose.yml config --quiet
```

## Start or update finaimine-ui

```powershell
docker compose -f deploy/docker-compose.yml up -d --build --wait
docker compose -f deploy/docker-compose.yml ps
$port = (docker compose -f deploy/docker-compose.yml port finaimine-ui 8080).Split(':')[-1]
$ui = "http://localhost:$port"
# From another PC use $ui = 'http://192.168.1.30:5173'
Start-Process $ui
# Sign in through the UI. Data serves markets and tracking. AI enables the assistant.
Start-Process "$ui/tracking"
# Search for a stock, ETF or fund, select its Yahoo symbol and submit a request.
# Requests stay pending until enabled in Data configuration.
```

## Check availability without restarting anything

```powershell
# Use the UI port configured in deploy/.env. An offline upstream returns a proxy error.
$ui = 'http://localhost:5173'
Invoke-RestMethod "$ui/healthz"
Invoke-RestMethod "$ui/health/data"
Invoke-RestMethod "$ui/health/ai"
# These Data pages use the workspace account, independent of the dashboard login.
Start-Process "$ui/wiki"
Start-Process "$ui/workspace-assistant"
Start-Process "$ui/tracking-requests"
```

## Optional clean rebuild

```powershell
# UI has no persistent Docker data. Clear browser site storage to reset local preferences.
# For a full reset use the finaimine-ai and finaimine-data reset commands on their hosts.
docker compose -f deploy/docker-compose.yml down --remove-orphans
docker compose -f deploy/docker-compose.yml build --no-cache
docker compose -f deploy/docker-compose.yml up -d --wait
```
