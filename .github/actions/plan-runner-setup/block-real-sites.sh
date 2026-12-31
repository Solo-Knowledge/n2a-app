#!/usr/bin/env bash
# Points the real story sites and the exit-IP check page at 0.0.0.0, so a plan run cannot call them with any tool
# (curl, Node, a browser). Tests use servers on 127.0.0.1. Run as root; needs the glibc resolver.
set -euo pipefail

hosts_file="${1:-/etc/hosts}"

# Every built-in source must be here (src/boundaries/workflows.test.ts). /etc/hosts has no wildcards.
sites=(
  truyenhh.com www.truyenhh.com
  webnovel.vn www.webnovel.vn cdn.webnovel.vn
  metruyenchu.com.vn www.metruyenchu.com.vn
  xtruyen.vn www.xtruyen.vn
  www.cloudflare.com
)

{
  echo "# n2a: real sites blocked during plan runs"
  for s in "${sites[@]}"; do
    # Both families: with only an IPv4 line the IPv6 address would still come from DNS.
    printf '0.0.0.0 %s\n:: %s\n' "$s" "$s"
  done
} >> "$hosts_file"

# Fail the setup (so the plan never starts) when a name still resolves to a real address.
for s in "${sites[@]}"; do
  found="$(getent ahosts "$s" | awk '{print $1}' | sort -u || true)"
  real="$(grep -vxE '0\.0\.0\.0|::' <<<"$found" || true)"
  if [[ -z "$found" || -n "$real" ]]; then
    echo "::error::$s is not blocked (resolves to: ${found//$'\n'/ })"
    exit 1
  fi
done
echo "Blocked ${#sites[@]} real sites for this run."
