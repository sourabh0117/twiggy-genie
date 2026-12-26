"use client";
/**
 * Voice with the browser's own speech features; our server never hears audio. What was heard goes into
 * the message box to be read and edited: nothing is sent until the user presses Send.
 */
import { useEffect, useRef, useState } from "react";

interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
type RecognitionClass = new () => Recognition;
const recognitionClass = () => {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in your browser, or type instead.",
  "service-not-allowed": "Voice input is turned off in this browser. Type instead.",
  "audio-capture": "No microphone was found. Type instead.",
  network: "Voice input needs a connection to the browser's speech service. Type instead.",
  "no-speech": "I did not hear anything. Try again.",
};

/** `reply` is Genie's latest finished reply, read aloud only when the user has switched speech on. */
export function Voice({ disabled, reply, onHeard }: { disabled: boolean; reply: { id: string; text: string } | null; onHeard: (text: string) => void }) {
  // Support is only known in the browser, so nothing shows on the server or where it is missing.
  const [can, setCan] = useState({ hear: false, speak: false });
  const [lang, setLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [listening, setListening] = useState(false);
  const [aloud, setAloud] = useState(false);
  const [problem, setProblem] = useState("");
  const current = useRef<Recognition | null>(null);
  const spoken = useRef<string | null>(null);

  useEffect(() => {
    setCan({ hear: Boolean(recognitionClass()), speak: "speechSynthesis" in window });
    return () => {
      current.current?.abort();
      window.speechSynthesis?.cancel();
    };
  }, []);

  // A message is on its way: late results must not refill the box.
  useEffect(() => {
    if (!disabled || !current.current) return;
    current.current.onresult = null;
    current.current.abort();
  }, [disabled]);

  useEffect(() => {
    if (!reply || spoken.current === reply.id) return;
    // A reply that was already there when speech was switched on stays unread.
    spoken.current = reply.id;
    if (!aloud || listening) return;
    const say = new SpeechSynthesisUtterance(reply.text);
    say.lang = /[\u0900-\u097f]/.test(reply.text) ? "hi-IN" : "en-IN";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(say);
  }, [reply, aloud, listening]);

  function listen() {
    if (listening) return current.current?.abort();
    const Class = recognitionClass();
    if (!Class) return;
    window.speechSynthesis?.cancel();
    setProblem("");
    const r = new Class();
    r.lang = lang;
    r.interimResults = true;
    r.onresult = (e) => onHeard(Array.from(e.results, (result) => result[0]!.transcript).join("").slice(0, 500));
    r.onerror = (e) => { if (e.error !== "aborted") setProblem(PROBLEMS[e.error] ?? "Voice input failed. Type instead."); };
    r.onend = () => setListening(false);
    current.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      setProblem("Voice input could not start. Type instead.");
    }
  }

  if (!can.hear && !can.speak) return null;
  return (
    <div className="voice">
      {can.hear && (
        <>
          <button type="button" className={`link mic ${listening ? "on" : ""}`} disabled={disabled} aria-pressed={listening} onClick={listen}>
            {listening ? "● Listening… tap to stop" : "🎤 Speak"}
          </button>
          <button type="button" className="link" disabled={listening} onClick={() => setLang(lang === "en-IN" ? "hi-IN" : "en-IN")}
            aria-label={`Voice input language: ${lang === "en-IN" ? "English" : "Hindi"}. Tap to change.`}>
            {lang === "en-IN" ? "English" : "हिन्दी"}
          </button>
        </>
      )}
      {can.speak && (
        <button type="button" className="link" aria-pressed={aloud} onClick={() => {
          if (aloud) window.speechSynthesis.cancel();
          setAloud(!aloud);
        }}>
          {aloud ? "🔊 Read replies: on" : "🔈 Read replies: off"}
        </button>
      )}
      {problem && <span className="blocked" role="alert">{problem}</span>}
    </div>
  );
}
