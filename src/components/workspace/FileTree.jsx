import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreVertical,
  Pencil,
  Trash2,
} from "lucide-react";
import { buildFileTree } from "@/lib/tree";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function Row({ node, depth, activePath, onSelect, onRename, onDelete, onNewFile, onNewFolder }) {
  const [open, setOpen] = useState(depth === 0);
  const isFolder = node.kind === "folder";

  return (
    <>
      <div
        className={cn(
          "group flex items-center gap-1 rounded pr-1 text-[12.5px]",
          activePath === node.path ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60",
        )}
        style={{ paddingLeft: `${depth * 12 + 4}px` }}
      >
        <button
          type="button"
          onClick={() => (isFolder ? setOpen((value) => !value) : onSelect(node.path))}
          className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left"
        >
          {isFolder ? (
            <>
              {open ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
              {open ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-primary/80" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-primary/80" />
              )}
            </>
          ) : (
            <>
              <span className="w-3.5 shrink-0" />
              <FileText className="h-3.5 w-3.5 shrink-0" />
            </>
          )}
          <span className="truncate font-mono text-[11.5px]">{node.name}</span>
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Actions for ${node.path}`}
              className="grid h-6 w-6 shrink-0 place-items-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-background group-hover:opacity-100"
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {isFolder && (
              <>
                <DropdownMenuItem onClick={() => onNewFile(node.path)}>
                  <FilePlus2 className="mr-2 h-3.5 w-3.5" /> New file
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onNewFolder(node.path)}>
                  <FolderPlus className="mr-2 h-3.5 w-3.5" /> New folder
                </DropdownMenuItem>
              </>
            )}
            <DropdownMenuItem onClick={() => onRename(node)}>
              <Pencil className="mr-2 h-3.5 w-3.5" /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem className="text-destructive" onClick={() => onDelete(node)}>
              <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {isFolder && open && (
        <div>
          {node.children.map((child) => (
            <Row
              key={child.path}
              node={child}
              depth={depth + 1}
              activePath={activePath}
              onSelect={onSelect}
              onRename={onRename}
              onDelete={onDelete}
              onNewFile={onNewFile}
              onNewFolder={onNewFolder}
            />
          ))}
          {!node.children.length && (
            <p className="py-1 font-mono text-[10.5px] text-muted-foreground/70" style={{ paddingLeft: `${(depth + 1) * 12 + 24}px` }}>
              empty
            </p>
          )}
        </div>
      )}
    </>
  );
}

export default function FileTree({ files, activePath, onSelect, onNewFile, onNewFolder, onRename, onDelete }) {
  const tree = useMemo(() => buildFileTree(files), [files]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Explorer</p>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="New file"
            onClick={() => onNewFile("")}
            className="grid h-6 w-6 place-items-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="New folder"
            onClick={() => onNewFolder("")}
            className="grid h-6 w-6 place-items-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto py-1 scrollbar-slim">
        {tree.children.length === 0 ? (
          <p className="px-3 py-6 text-center font-mono text-[11px] text-muted-foreground">No files yet</p>
        ) : (
          tree.children.map((node) => (
            <Row
              key={node.path}
              node={node}
              depth={0}
              activePath={activePath}
              onSelect={onSelect}
              onRename={onRename}
              onDelete={onDelete}
              onNewFile={onNewFile}
              onNewFolder={onNewFolder}
            />
          ))
        )}
      </div>
    </div>
  );
}