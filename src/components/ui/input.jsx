import * as React from "react"

import { cn } from "@/lib/utils"
import VoiceButton from "@/components/voice/VoiceButton"

const VOICE_EXCLUDED_TYPES = new Set(["password", "hidden", "file", "checkbox", "radio", "submit", "button", "reset", "image"])

const Input = React.forwardRef(({ className, type = "text", onChange, value, ...props }, ref) => {
  const valueRef = React.useRef(value)
  valueRef.current = value
  const supportsVoice = Boolean(onChange) && !VOICE_EXCLUDED_TYPES.has(type)
  const appendTranscript = (transcript) => {
    const current = String(valueRef.current ?? "")
    const next = current.trim() ? `${current.trim()} ${transcript}` : transcript
    onChange({ target: { value: next, name: props.name, type, id: props.id }, currentTarget: { value: next, name: props.name, type, id: props.id } })
  }

  return (
    <div className="relative w-full">
      <input
        type={type}
        value={value}
        onChange={onChange}
        className={cn(
          "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          supportsVoice && "pr-10",
          className
        )}
        ref={ref}
        {...props}
      />
      {supportsVoice && (
        <div className="absolute right-1 top-1/2 -translate-y-1/2">
          <VoiceButton disabled={props.disabled} onTranscript={appendTranscript} />
        </div>
      )}
    </div>
  )
})
Input.displayName = "Input"

export { Input }
