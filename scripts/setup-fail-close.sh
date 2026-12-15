#!/bin/sh
# macOS / Surge Enhanced Mode or Clash (Mihomo) TUN. Share one PF guard.
set -eu
PATH=/usr/bin:/bin:/usr/sbin:/sbin
export PATH
export LC_ALL=C
label=local.surge-lan-guard
anchor=com.apple/000.surge-lan-guard
base=/Library/PrivilegedHelperTools/$label
plist=/Library/LaunchDaemons/$label.plist
token=/var/run/$label.token

usage() {
    cat <<'HELP'
Usage: scripts/setup-fail-close.sh COMMAND [--engine surge|clash] [--interface enN] [--confirm]
  check              Detect the LAN and selected tunnel; validate both PF policies
  rules              Print the locked PF policy without applying it
  install | trial    Start a 180-second trial (sudo; flushes PF states)
  install --confirm  Install persistently now or keep an active trial (sudo)
  status             Show daemon and active PF rules (sudo)
  remove             Stop the guard and remove its PF anchor and files (sudo)

Use --engine and --interface with check, rules, install or trial. Surge is
the default. Clash requires a running Mihomo core with TUN and auto-route.
Only the selected LAN's private IPv4 subnet stays reachable while locked. Do not
install over a VPN. With --confirm there is no rollback after validation.
HELP
}

die() { echo "$*" >&2; exit 1; }

validate_interface() {
    # This value is interpolated into PF syntax, including at boot.
    case "$lan_if" in en[0-9]*) ;; *) die 'Expected an enN interface';; esac
    case "${lan_if#en}" in *[!0-9]*) die 'Invalid interface name';; esac
}

select_interface() {
    # The default route may be a utun or a lockdown reject route. Only use
    # Ethernet/Wi-Fi hardware ports, never a VPN, bridge or virtual interface.
    ports=$(networksetup -listallhardwareports | awk '$1 == "Device:" && $2 ~ /^en[0-9]+$/ {print $2}')
    if [ -z "$lan_if" ]; then
        candidates=$({ printf '%s\n' "$ports"; ifconfig -a; } | awk '
            /^en[0-9]+$/ { hw[$1]=1; next }
            /^[^ \t]/ { nic=$1; sub(/:$/, "", nic) }
            hw[nic] && $1 == "inet" && $2 !~ /^(169\.254\.|0\.)/ && !seen[nic]++ { print nic }')
        set -- $candidates
        [ "$#" = 1 ] || die "Cannot choose a single LAN (${candidates:-none}). Use --interface enN."
        lan_if=$1
    fi
    validate_interface
    printf '%s\n' "$ports" | grep -Fxq "$lan_if" || die "Not a hardware port: $lan_if"
}

rules() {
    # PF follows DHCP changes on this adapter without trusting other interfaces.
    printf 'lan_if = "%s"\n' "$lan_if"
    if [ "$1" = locked ]; then
        cat <<'PF'
table <sg_private> const { 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 169.254.0.0/16 }
# DNS, DoT and DoQ on all interfaces, IPv4 and IPv6, before local exceptions.
# Keep Bonjour (UDP 5353) available for nearby device discovery.
block drop out quick proto { tcp udp } from any to any port { 53 853 }
pass quick on lo0 inet from 127.0.0.0/8 to 127.0.0.0/8 no state
pass quick on lo0 inet6 from ::1 to ::1 no state
# Continuity uses dynamic ports on Apple peer Wi-Fi. Require link-local
# endpoints and leave Apple's AirDrop and app firewall rules in the path.
pass on { awdl0 llw0 } inet6 proto { tcp udp icmp6 } from fe80::/10 to fe80::/10 tag SG_NEAR no state
pass on { awdl0 llw0 } inet6 proto icmp6 from { :: fe80::/10 } to ff02::/16 tag SG_NEAR no state
pass on { awdl0 llw0 } inet6 proto udp from fe80::/10 to ff02::/16 port 5353 tag SG_NEAR no state
block drop quick inet6 all ! tagged SG_NEAR
block drop quick on ! $lan_if inet all
# DHCP must work before the adapter has an address. No floating PF states.
pass out quick on $lan_if inet proto udp from { 0.0.0.0 ($lan_if:0) } port 68 to { 255.255.255.255 ($lan_if:network:0) } port 67 no state
pass in quick on $lan_if inet proto udp from <sg_private> port 67 to { 255.255.255.255 <sg_private> } port 68 no state
# Require both endpoints to be private AND on the primary attached network.
block drop quick inet from ! <sg_private> to any
block drop quick inet from ! ($lan_if:network:0) to any
pass on $lan_if inet proto udp from any to 224.0.0.251 port 5353 tag SG_MDNS no state
block drop quick inet from any to ! <sg_private> ! tagged SG_MDNS
block drop quick inet from any to ! ($lan_if:network:0) ! tagged SG_MDNS
PF
    else
        # Keep direct DNS blocked on the physical LAN while the VIF is up.
        echo 'block drop out quick on $lan_if proto { tcp udp } from any to any port { 53 853 }'
    fi
}

surge_vif() {
    # Identify the service by bundle ID, not its user-editable display name.
    pgrep -x Surge >/dev/null || return 1
    services=$(scutil --nc list) || return 1
    service=$(printf '%s\n' "$services" | awk '/VPN \(com\.nssurge\.surge-mac\)/ {
        for (i=2; i<=NF; i++) if ($i == "VPN") { print $(i-1); exit }
    }')
    if [ -n "$service" ]; then
        vif=$(scutil --nc status "$service" | awk '
            NR == 1 && $1 != "Connected" { exit }
            $1 == "InterfaceName" && $3 ~ /^utun[0-9]+$/ { print $3; exit }')
    else
        # Older Surge versions publish a VIF but no Network Connection entry.
        # Require both Surge addresses on the same utun, not just any VPN.
        vif=$(scutil --nwi | awk '
            $2 == ":" && $3 == "flags" { nic=$1; addr="" }
            $1 == "address" { addr=$3 }
            nic ~ /^utun[0-9]+$/ && addr == "198.18.0.1" && $1 == "VPN" && $4 == "254.1.1.1" { print nic; exit }')
    fi
    [ -n "$vif" ]
}

routed_vif() {
    route -n get "$1" 2>/dev/null | awk '
        $1 == "interface:" && $2 ~ /^utun[0-9]+$/ { nic=$2 }
        /REJECT|BLACKHOLE/ { blocked=1 }
        END { if (!nic || blocked) exit 1; print nic }'
}

clash_owns_vif() {
    # On Darwin, utunN is kernel control unit N+1. The fake-IP address is
    # not unique to Mihomo. Check the actual socket owner, not a GUI PID.
    pid=$(netstat -anv -p kctl 2>/dev/null | awk -v index0="${vif#utun}" '
        $1 == "kctl" && $NF == "com.apple.net.utun_control" && $(NF-2) == index0+1 {
            # macOS prints process:pid (older versions: pid). Names can be truncated.
            sub(/^.*:/, "", $8)
            if ($8 ~ /^[1-9][0-9]*$/) print $8
        }')
    case "$pid" in ''|*[!0-9]*) return 1;; esac
    owner=$(ps -p "$pid" -o comm= 2>/dev/null) || return 1
    case "${owner##*/}" in
        mihomo|mihomo-alpha|mihomo-smart|verge-mihomo|verge-mihomo-alpha|clash-meta|FlClashCore) return 0;;
        *) return 1;;
    esac
}

healthy() {
    # Both halves of IPv4 must route through the selected engine's tunnel.
    # These are routing table lookups, not network requests.
    case "$engine" in
        surge)
            surge_vif || return 1
            [ "$(routed_vif 1.1.1.1)" = "$vif" ] || return 1;;
        clash)
            vif=$(routed_vif 1.1.1.1) || return 1
            clash_owns_vif || return 1;;
        *) return 1;;
    esac
    [ "$(routed_vif 208.67.222.222)" = "$vif" ]
}

apply() {
    rules "$1" | pfctl -a "$anchor" -f -
    # Pre-existing PF states otherwise bypass newly installed block rules.
    if [ "$1" = locked ]; then pfctl -F states; fi
    logger -t "$label" "PF policy: $1"
}

watch() {
    # Do not depend on a live network or a DHCP lease at boot.
    IFS= read -r lan_if < "$base/interface"
    validate_interface
    # A missing or corrupt engine selection must never unlock another VPN.
    engine=unknown
    IFS= read -r engine < "$base/engine" || engine=unknown
    # Use the stock macOS wildcard, never reload pf.conf or disable global PF.
    pfctl -sr | grep -Fq 'anchor "com.apple/*"' || exit 1
    apply locked
    if [ ! -s "$token" ] || ! pfctl -si | grep -q '^Status: Enabled'; then
        result=$(pfctl -E 2>&1)
        ref=$(printf '%s\n' "$result" | awk '/Token/ {print $NF}')
        case "$ref" in ''|*[!0-9]*) exit 1;; esac
        printf '%s\n' "$ref" > "$token"
    fi
    mode=locked
    ticks=0
    trap 'apply locked; exit 0' TERM INT HUP
    while :; do
        next=locked
        if healthy; then next=online; fi
        if [ "$mode" != "$next" ]; then
            apply "$next"
            mode=$next
        fi
        ticks=$((ticks + 1))
        if [ "$ticks" -ge 10 ]; then
            # Restart locked if another service reset PF or removed our anchor.
            pfctl -si | grep -q '^Status: Enabled' || exit 1
            pfctl -a "$anchor" -sr | grep -q 'block drop' || exit 1
            ticks=0
        fi
        sleep 1
    done
}

# Older installs and trials predate the engine file and always run Surge.
installed_engine() {
    if [ -f "$base/engine" ]; then head -1 "$base/engine"; else echo surge; fi
}

# launchd registers jobs before their processes reach the running state.
wait_until() {
    attempts=0
    until "$@"; do
        [ "$attempts" -lt 10 ] || return 1
        attempts=$((attempts + 1))
        sleep 1
    done
}

running() {
    launchctl print "system/$1" 2>/dev/null | grep -Eq '^[[:space:]]*state = running$'
}

unloaded() {
    ! launchctl print "system/$1" >/dev/null 2>&1
}

stop_job() {
    launchctl bootout "system/$1" 2>/dev/null || :
    wait_until unloaded "$1" || die "Could not unload $1."
}

guard_ready() {
    running "$label" &&
        pfctl -si 2>/dev/null | grep -q '^Status: Enabled' &&
        pfctl -a "$anchor" -sr 2>/dev/null | grep -q 'block drop'
}

remove_files() {
    rm -f "$base/guard" "$base/interface" "$base/engine" "$base/daemon.plist" "$base/rollback.plist"
    rmdir "$base"
}

remove() {
    rm -f "$plist"
    # Wait for the daemon's shutdown trap before clearing just our anchor.
    stop_job "$label"
    if [ -s "$token" ] || pfctl -a "$anchor" -sr >/dev/null 2>&1; then
        pfctl -a "$anchor" -F rules
    fi
    if [ -s "$token" ]; then
        pfctl -X "$(head -1 "$token")"
        rm -f "$token"
    fi
    remove_files
}

check() {
    echo "LAN: $lan_if (attached private IPv4 subnet)"
    for mode in locked online; do
        # pfctl prints its generic -f warning even in parse-only (-n) mode.
        if ! errors=$(rules "$mode" | pfctl -a "$anchor" -nf - 2>&1); then
            die "$mode PF validation failed: $errors"
        fi
    done
    echo 'Locked and online PF policies validated.'
    if healthy; then
        echo "$engine: online ($vif)"
    else
        echo "$engine: not verified; policy would be locked"
        if [ "$engine" = clash ]; then
            echo 'Check Mihomo TUN mode, auto-route and the routed utun owner. System proxy alone is insufficient.'
            # Do not strand a new user behind a guard that cannot recognize their client.
            [ "$command" = check ] || die 'Start a supported Clash TUN before installation.'
        fi
    fi
}

trial() {
    [ ! -e "$plist" ] && [ ! -e "$base" ] || die 'Already installed; check status or remove first.'
    pfctl -sr | grep -Fq 'anchor "com.apple/*"' || die 'Missing the stock com.apple/* PF anchor.'
    check
    mkdir -p /Library/PrivilegedHelperTools
    mkdir -m 755 "$base"
    printf '%s\n' "$lan_if" > "$base/interface"
    printf '%s\n' "$engine" > "$base/engine"
    install -o root -g wheel -m 755 "$0" "$base/guard"
    cat > "$base/daemon.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key><array><string>$base/guard</string><string>watch</string></array>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>2</integer>
</dict></plist>
PLIST
    plutil -lint "$base/daemon.plist"
    # Separate rollback job survives a lost SSH connection. No boot install yet.
    cat > "$base/rollback.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>Label</key><string>$label.rollback</string>
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>-c</string>
    <string>sleep 180; [ -e '$plist' ] || '$base/guard' remove</string></array>
  <key>RunAtLoad</key><true/>
</dict></plist>
PLIST
    stop_job "$label.rollback"
    if ! launchctl bootstrap system "$base/rollback.plist" || ! wait_until running "$label.rollback"; then
        stop_job "$label.rollback"
        remove_files
        die 'Rollback timer failed to start. No firewall rules were applied.'
    fi
    launchctl bootstrap system "$base/daemon.plist" || die 'Guard failed to start. Trial rollback remains armed.'
}

persist() {
    install -o root -g wheel -m 644 "$base/daemon.plist" "$plist"
    stop_job "$label.rollback"
    echo 'Persistent at boot.'
}

command=${1:-help}
case "$command" in
    help|-h|--help) usage; exit;;
    check|rules|trial|install|watch|status|remove) ;;
    *) usage >&2; exit 2;;
esac
[ "$(uname -s)" = Darwin ] || die 'Requires macOS with Surge Enhanced Mode or Clash TUN.'
shift
engine=
lan_if=
confirm=0
while [ "$#" -gt 0 ]; do
    case "$command:$1" in
        install:--confirm)
            [ "$confirm" = 0 ] || die 'Duplicate --confirm'
            confirm=1;;
        check:--engine|rules:--engine|trial:--engine|install:--engine)
            [ -z "$engine" ] || die 'Duplicate --engine'
            case "${2:-}" in
                surge) engine=surge;;
                clash|mihomo) engine=clash;;
                *) die 'Expected --engine surge or --engine clash';;
            esac
            shift;;
        check:--interface|rules:--interface|trial:--interface|install:--interface)
            [ -z "$lan_if" ] && [ -n "${2:-}" ] || die 'Expected one --interface enN'
            lan_if=$2
            validate_interface
            shift;;
        *) die "Unexpected argument for $command: $1";;
    esac
    shift
done
case "$command" in
    check) engine=${engine:-surge}; select_interface; check; exit;;
    rules) select_interface; rules locked; exit;;
esac
[ "$(id -u)" = 0 ] || die 'Requires sudo'
umask 022
case "$command" in
    trial|install)
        # A previous attempt may have armed rollback but never started watch.
        # Cancel its timer before reusing the paths; never reset a live guard.
        if [ -f "$base/interface" ] && [ ! -e "$plist" ] && [ ! -e "$token" ] && unloaded "$label"; then
            echo 'Cleaning up an incomplete trial.'
            stop_job "$label.rollback"
            remove_files
        fi
        if [ "$confirm" = 1 ] && [ -f "$base/interface" ] && [ ! -e "$plist" ]; then
            # Reuse the running trial rather than restarting PF or its timer.
            IFS= read -r active_if < "$base/interface"
            [ -z "$lan_if" ] || [ "$lan_if" = "$active_if" ] || die "Trial is using $active_if, not $lan_if."
            active_engine=$(installed_engine)
            [ -z "$engine" ] || [ "$engine" = "$active_engine" ] || die "Trial is using $active_engine, not $engine."
            wait_until running "$label.rollback" || die 'No active trial.'
        else
            engine=${engine:-surge}
            select_interface
            trial
        fi
        wait_until guard_ready || die 'Guard or PF rules not ready. Trial rollback remains armed.'
        if [ "$confirm" = 1 ]; then
            persist
        else
            echo 'Trial active for 180 seconds. Test LAN access, then run install --confirm to keep it.'
        fi;;
    watch) watch;;
    status)
        if [ -f "$base/interface" ]; then
            echo "Engine: $(installed_engine)"
        fi
        if [ -e "$plist" ]; then echo 'Boot daemon: installed'; else echo 'Boot daemon: not installed'; fi
        launchctl print "system/$label" | grep -m 1 'state =' || echo 'Daemon not loaded'
        pfctl -si | head -1
        pfctl -a "$anchor" -sr;;
    remove) [ -d "$base" ] || die 'Not installed'; remove;;
esac
