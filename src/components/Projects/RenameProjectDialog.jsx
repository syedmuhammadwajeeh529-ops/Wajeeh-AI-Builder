import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function RenameProjectDialog({ project, open, onClose, onSubmit }) {
  const [name, setName] = useState("");

  useEffect(() => {
    if (open) setName(project?.name ?? "");
  }, [open, project]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[15px]">Rename project</DialogTitle>
          <DialogDescription className="text-[12px]">The project name is shown everywhere in your workspace.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="project-name" className="font-mono text-[11px] text-muted-foreground">
            name
          </Label>
          <Input
            id="project-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && name.trim() && onSubmit(name.trim())}
            autoFocus
          />
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={!name.trim()} onClick={() => onSubmit(name.trim())}>
            Save name
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}