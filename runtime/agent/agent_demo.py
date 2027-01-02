#!/usr/bin/env python3
"""Scripted demo agent for the rustos agentic shell (A1+A2).

Connects to the runtime agent door, proves identity against
rust-services (via the runtime), reads structured state,
subscribes to diffs, opens Terminal through the same dispatch
door a click uses, types in the PTY, attempts one action it
has no grant for (visible denial), and reads its audit
receipts. The human watches the badge/cursor/STOP overlay in
the shell frame the whole time.

Usage: AGENT_TOKEN=... python3 agent_demo.py --socket PATH
Token via env only -- never argv (ps), never component JS.
"""
import argparse, json, os, socket, sys, time

class Agent:
    def __init__(self, path):
        """Initialises the object."""
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.connect(path)
        self.buf = b""
        self.id = 0
        self.events = []
    def _line(self, timeout=10):
        """Reads one protocol line."""
        self.sock.settimeout(timeout)
        while b"\n" not in self.buf:
            d = self.sock.recv(65536)
            if not d:
                raise EOFError("agent door closed")
            self.buf += d
        line, self.buf = self.buf.split(b"\n", 1)
        return json.loads(line)
    def call(self, mtype, **kw):
        """Calls a service method and returns the reply."""
        self.id += 1
        msg = {"v": 1, "id": self.id, "type": mtype, **kw}
        self.sock.sendall((json.dumps(msg) + "\n").encode())
        while True:
            m = self._line()
            if m.get("type") == "event":
                self.events.append(m)
                print("event:", json.dumps(m)[:200])
                continue
            return m
    def drain(self, seconds=0.6):
        """Drains pending protocol messages."""
        end = time.time() + seconds
        while time.time() < end:
            try:
                m = self._line(timeout=max(0.05, end - time.time()))
            except (TimeoutError, socket.timeout):
                break
            if m.get("type") == "event":
                self.events.append(m)
                print("event:", json.dumps(m)[:200])

def main():
    """Program entry point."""
    ap = argparse.ArgumentParser()
    ap.add_argument("--socket", required=True)
    ap.add_argument("--token-env", default="AGENT_TOKEN")
    ap.add_argument("--echo", default="hello-agent")
    ap.add_argument("--request-terminal", action="store_true",
                    help="A2: if terminal act is denied, "
                         "request_scope shell:act:terminal "
                         "and wait for the human's card "
                         "decision, then retry")
    args = ap.parse_args()
    token = os.environ.get(args.token_env, "")
    if not token:
        print(f"set {args.token_env}", file=sys.stderr)
        return 2
    ag = Agent(args.socket)
    hello = ag.call("hello", token=token)
    print("hello:", json.dumps(hello)[:400])
    if not hello.get("ok"):
        return 1
    snap = ag.call("state.snapshot")
    wins = snap["result"]["windows"]
    print("snapshot seq", snap["seq"], "windows",
          [(w["name"], w["open"], len(w.get("actions", [])))
           for w in wins], "receipt", snap.get("receipt"))
    sub = ag.call("state.subscribe", since_seq=snap["seq"])
    print("subscribe ok", sub.get("ok"))
    r = ag.call("act", component="launcher", action_id="launch-terminal", event="click", payload={})
    print("open terminal:", json.dumps(r)[:200])
    ag.drain()
    r = ag.call("act", component="terminal", action_id="",
                event="input",
                payload={"text": f"echo {args.echo}"})
    print("type:", json.dumps(r)[:160])
    if not r.get("ok") and args.request_terminal:
        r = ag.call("request_scope",
                    grants=["shell:act:terminal"],
                    reason="type one echo in the terminal",
                    ttl_secs=900)
        print("request_scope:", json.dumps(r)[:240])
        print("waiting for human approval card decision...")
        ag.drain(30)
        dec = [e for e in ag.events
               if e.get("event") == "grant.decided"]
        print("decision:", json.dumps(dec[-1])[:240]
              if dec else "none (timeout?)")
        if dec and dec[-1].get("decision") == "approve":
            time.sleep(0.2)
            r = ag.call("act", component="terminal",
                        action_id="", event="input",
                        payload={"text": f"echo {args.echo}"})
            print("type after approval:",
                  json.dumps(r)[:160])
    r = ag.call("act", component="terminal", action_id="",
                event="key", payload={"key": "Enter"})
    print("enter:", json.dumps(r)[:160])
    ag.drain(1.2)
    # deliberate out-of-scope act: no shell:act:sysinfo grant
    r = ag.call("act", component="sysinfo", action_id="refresh-btn",
                event="click", payload={})
    print("out-of-scope sysinfo (expect denial):",
          json.dumps(r)[:240])
    ag.drain()
    audit = ag.call("audit.list", limit=20)
    entries = audit.get("result", {}).get("entries", [])
    print(f"audit: {len(entries)} entries")
    for e in entries:
        print(" ", e.get("seq"), e.get("principal"),
              e.get("act"), e.get("component"), e.get("id"),
              e.get("result"), e.get("code"))
    print("events seen:", len(ag.events))
    return 0

if __name__ == "__main__":
    sys.exit(main())
