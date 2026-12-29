import { useEffect, useState } from "react";
import { Github, Loader2, Link2, Unlink, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(body.error || "GitHub request failed"), { code: body.code, status: response.status });
  return body;
}

export default function GitHubPushDialog({ projectId, open, onOpenChange }) {
  const [status, setStatus] = useState(null);
  const [token, setToken] = useState("");
  const [repository, setRepository] = useState("");
  const [branch, setBranch] = useState("main");
  const [loading, setLoading] = useState(false);

  const refresh = async () => setStatus(await request("/api/github/status"));
  useEffect(() => {
    if (open) refresh().catch((error) => toast.error(error.message));
  }, [open]);

  const connect = async () => {
    setLoading(true);
    try {
      const result = await request("/api/github/connection", { method: "PUT", body: JSON.stringify({ token }) });
      setToken("");
      await refresh();
      toast.success(`Connected GitHub account @${result.account}`);
    } catch (error) { toast.error(error.message); }
    finally { setLoading(false); }
  };
  const disconnect = async () => {
    setLoading(true);
    try {
      await request("/api/github/connection", { method: "DELETE" });
      await refresh();
      toast.success("GitHub disconnected");
    } catch (error) { toast.error(error.message); }
    finally { setLoading(false); }
  };
  const push = async () => {
    setLoading(true);
    try {
      const result = await request("/api/github/push", {
        method: "POST",
        body: JSON.stringify({ projectId, repository: repository.trim(), branch: branch.trim() || "main" }),
      });
      await refresh();
      toast.success(`Pushed ${result.filesPushed} files to ${result.repository}`);
      onOpenChange(false);
    } catch (error) { toast.error(error.message); }
    finally { setLoading(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[15px]"><Github className="h-4 w-4" /> Push to GitHub</DialogTitle>
          <DialogDescription className="text-[12px]">Connect with a fine-grained GitHub token, then push this project's source files to a repository you can write to.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="rounded-md border border-border bg-muted/30 p-3 text-[12px]">
            <div className="flex items-center justify-between">
              <span className="font-medium">{status?.connected ? "GitHub connected" : "GitHub not connected"}</span>
              {status?.connected ? <span className="text-emerald-600">Connected</span> : <span className="text-muted-foreground">Not connected</span>}
            </div>
            <p className="mt-1 text-muted-foreground">{status ? `${status.pushesRemaining} of ${status.pushLimit} pushes remaining in the rolling 7-day window` : "Loading usage…"}</p>
          </div>
          {!status?.connected ? (
            <div className="space-y-2">
              <Label htmlFor="github-token">Fine-grained personal access token</Label>
              <Input id="github-token" type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} placeholder="github_pat_…" />
              <p className="text-[11px] leading-4 text-muted-foreground">Grant access only to the target repository with Contents: Read and write. The token is encrypted before storage and never returned to the browser.</p>
              <Button className="w-full" onClick={connect} disabled={loading || !token.trim()}><Link2 className="mr-2 h-4 w-4" /> Connect GitHub</Button>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="github-repository">Repository</Label>
                <Input id="github-repository" value={repository} onChange={(event) => setRepository(event.target.value)} placeholder="username/repository" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="github-branch">Branch</Label>
                <Input id="github-branch" value={branch} onChange={(event) => setBranch(event.target.value)} placeholder="main" />
              </div>
              <DialogFooter className="gap-2 sm:gap-2">
                <Button variant="outline" onClick={disconnect} disabled={loading}><Unlink className="mr-2 h-4 w-4" /> Disconnect</Button>
                <Button onClick={push} disabled={loading || !repository.trim() || status?.pushesRemaining === 0}>
                  {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UploadCloud className="mr-2 h-4 w-4" />} Push project
                </Button>
              </DialogFooter>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
