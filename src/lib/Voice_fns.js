import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";

// Voice input: the browser records audio, uploads it privately, and this turns it
// into the sentence the developer spoke.
export const transcribeSpeech = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ fileUri: z.string().min(4).max(600) }))
  .handler(async ({ data, context }) => {
    const transcript = await context
      .getBase44()
      .asServiceRole.integrations.Core.TranscribeAudio({ audio_url: data.fileUri });

    return { text: String(transcript ?? "").replace(/\s+/g, " ").trim().slice(0, 4000) };
  });