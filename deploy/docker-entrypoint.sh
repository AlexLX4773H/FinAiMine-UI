#!/bin/sh
set -eu

strip_slashes() {
  val="$1"
  while [ "${val%/}" != "$val" ]; do
    val="${val%/}"
  done
  printf '%s' "$val"
}

validate_url() {
  name="$1"
  val="$2"
  case "$val" in
    http://?* | https://?*) ;;
    *)
      echo "ERROR: $name must start with http:// or https:// (got '$val')" >&2
      exit 1
      ;;
  esac
  # Reject characters that could break nginx config syntax.
  if printf '%s' "$val" | grep -Eq '[[:space:]"'\'';{}$\\]'; then
    echo "ERROR: $name contains unsupported characters (got '$val')" >&2
    exit 1
  fi
}

# Resolve plain http://hostnames from /etc/hosts locally (zero network) so
# host-gateway aliases work even if Docker's embedded DNS does not expose them.
resolve_local_upstream() {
  url="$1"
  case "$url" in
    http://*) ;;
    *)
      printf '%s' "$url"
      return
      ;;
  esac
  rest="${url#http://}"
  authority="${rest%%/*}"
  suffix=""
  if [ "$authority" != "$rest" ]; then
    suffix="/${rest#*/}"
  fi
  case "$authority" in
    \[*\])
      printf '%s' "$url"
      return
      ;;
  esac
  host="${authority%%:*}"
  port=""
  if [ "$host" != "$authority" ]; then
    port=":${authority#*:}"
  fi
  # Leave literal IPv4 addresses untouched.
  if printf '%s' "$host" | grep -Eq '^[0-9]+(\.[0-9]+){3}$'; then
    printf '%s' "$url"
    return
  fi
  ip=$(awk -v target="$host" '
    /^[[:space:]]*#/ || NF < 2 { next }
    $1 ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/ {
      for (i = 2; i <= NF; i++) {
        if ($i == target) {
          print $1
          exit
        }
      }
    }
  ' /etc/hosts 2>/dev/null || true)
  if [ -n "$ip" ]; then
    printf 'http://%s%s%s' "$ip" "$port" "$suffix"
  else
    printf '%s' "$url"
  fi
}

DATA_URL="$(strip_slashes "${DATA_URL:-http://host.docker.internal:8090}")"
AI_URL="$(strip_slashes "${AI_URL:-http://host.docker.internal:8000}")"

validate_url "DATA_URL" "$DATA_URL"
validate_url "AI_URL" "$AI_URL"

DATA_UPSTREAM="$(resolve_local_upstream "$DATA_URL")"
AI_UPSTREAM="$(resolve_local_upstream "$AI_URL")"

if [ -z "${NGINX_RESOLVER:-}" ]; then
  NGINX_RESOLVER="$(awk '
    /^nameserver[[:space:]]+/ {
      ip = $2
      if (ip ~ /:/) ip = "[" ip "]"
      print ip
      exit
    }
  ' /etc/resolv.conf 2>/dev/null || true)"
fi
NGINX_RESOLVER="${NGINX_RESOLVER:-127.0.0.11}"

export DATA_URL AI_URL DATA_UPSTREAM AI_UPSTREAM NGINX_RESOLVER

envsubst '$DATA_URL $AI_URL $DATA_UPSTREAM $AI_UPSTREAM $NGINX_RESOLVER' \
  < /etc/nginx/finaimine.conf.template \
  > /etc/nginx/conf.d/default.conf
