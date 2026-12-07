import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const COPY = {
  "create-file": {
    title: "New file",
    description: "Give the file a path inside the project, e.g. src/utils/helpers.py",
    action: "Create file",
  },
  "create-folder": {
    title: "New folder",
    description: "Give the folder a path, e.g. src/components",
    action: "Create folder",
  },
  rename: {
    title: "Rename",
    description: "Enter the new path for this entry",
    action: "Rename",
  },
};

export default function FileDialog({ open, mode, initialValue = "", onClose, onSubmit }) {
  const [value, setValue] = useState(initialValue);
  const copy = COPY[mode] ?? COPY["create-file"];

  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open, initialValue]);

  const submit = () => {
    const next = value.trim();
    if (!next) return;
    onSubmit(next);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-[15px]">{copy.title}</DialogTitle>
          <DialogDescription className="text-[12px]">{copy.description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label htmlFor="path-input" className="font-mono text-[11px] text-muted-foreground">
            path
          </Label>
          <Input
            id="path-input"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && submit()}
            autoFocus
            spellCheck={false}
            className="font-mono text-[12px]"
            placeholder="src/main.py"
          />
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={submit} disabled={!value.trim()}>
            {copy.action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}