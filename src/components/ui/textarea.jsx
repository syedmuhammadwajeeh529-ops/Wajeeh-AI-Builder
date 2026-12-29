import * as React from "react"

import { cn } from "@/lib/utils"
import VoiceButton from "@/components/voice/VoiceButton"

const Textarea = React.forwardRef(({ className, onChange, value, ...props }, ref) => {
  const valueRef = React.useRef(value)
  valueRef.current = value
  const appendTranscript = (transcript) => {
    const current = String(valueRef.current ?? "")
    const next = current.trim() ? `${current.trim()} ${transcript}` : transcript
    onChange?.({ target: { value: next, name: props.name, type: "textarea", id: props.id }, currentTarget: { value: next, name: props.name, type: "textarea", id: props.id } })
  }

  return (
    <div className="relative w-full">
      <textarea
        value={value}
        onChange={onChange}
        className={cn(
          "flex min-h-[60px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm pr-10",
          className
        )}
        ref={ref}
        {...props}
      />
      {onChange && (
        <div className="absolute right-1 top-1">
          <VoiceButton disabled={props.disabled} onTranscript={appendTranscript} />
        </div>
      )}
    </div>
  )
})
Textarea.displayName = "Textarea"

export { Textarea }
