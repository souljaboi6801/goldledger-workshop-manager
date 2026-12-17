"use client";

import { useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { transcribe } from "@/lib/assistant";

const MAX_SECONDS = 60;

/**
 * Push to talk: press to record, press again to stop. The text goes into the chat box for the
 * owner to check and edit; nothing is sent until they press Send.
 */
export function VoiceButton({ onText, disabled }: { onText: (text: string) => void; disabled?: boolean }) {
  const [state, setState] = useState<"idle" | "recording" | "working">("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const start = async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      toast.error("Allow the microphone to speak to the assistant.");
      return;
    }
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      if (timer.current) clearTimeout(timer.current);
      setState("working");
      try {
        const text = await transcribe(new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
        if (text) onText(text);
        else toast.error("Nothing was heard. Please try again.");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "The voice note could not be read");
      } finally {
        setState("idle");
      }
    };
    recorder.current = rec;
    rec.start();
    setState("recording");
    timer.current = setTimeout(() => rec.state === "recording" && rec.stop(), MAX_SECONDS * 1000);
  };

  const stop = () => recorder.current?.state === "recording" && recorder.current.stop();

  return (
    <Button
      type="button"
      size="icon"
      variant={state === "recording" ? "destructive" : "outline"}
      disabled={disabled || state === "working"}
      onClick={state === "recording" ? stop : start}
      aria-label={state === "recording" ? "Stop recording" : "Speak a message"}
      title={state === "recording" ? "Stop and turn into text" : "Speak (Tamil, Tanglish or English)"}
    >
      {state === "working" ? <Loader2 className="h-5 w-5 animate-spin" />
        : state === "recording" ? <Square className="h-4 w-4" /> : <Mic className="h-5 w-5" />}
    </Button>
  );
}
