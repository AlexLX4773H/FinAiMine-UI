# FinAiMine UI · Windows PowerShell

## Start from the repository root with Docker Desktop

```powershell
if (!(Test-Path deploy/.env)) { Copy-Item deploy/.env.example deploy/.env }
# Local defaults use DATA_URL=http://host.docker.internal:8090 and AI_URL=http://host.docker.internal:8000
# LAN example uses DATA_URL=http://192.168.1.10:8090 and AI_URL=http://192.168.1.20:8000
# Set UI_PORT=5173. On Data set JOBRUNNER_RETURN_ORIGINS and on AI set UI_ORIGINS
# to the browser address, e.g. http://192.168.1.30:5173 or http://localhost:5173.
Start-Process notepad.exe -ArgumentList deploy/.env -Wait
docker compose -f deploy/docker-compose.yml up -d --build --wait
docker compose -f deploy/docker-compose.yml ps
Start-Process http://localhost:5173
# For LAN access use the UI host address, e.g. http://192.168.1.30:5173/tracking
```

## Check each service or apply new LAN addresses

```powershell
docker compose -f deploy/docker-compose.yml up -d --force-recreate --wait
Invoke-RestMethod http://localhost:5173/healthz
Invoke-RestMethod http://localhost:5173/health/data
Invoke-RestMethod http://localhost:5173/health/ai
```

## Optional clean rebuild

```powershell
# UI has no persistent Docker data. Clear this site's browser storage to reset local preferences.
# Use the Data and AI reset commands on their respective hosts to delete stored data.
docker compose -f deploy/docker-compose.yml down --volumes --remove-orphans
docker compose -f deploy/docker-compose.yml build --no-cache
docker compose -f deploy/docker-compose.yml up -d --wait
```
