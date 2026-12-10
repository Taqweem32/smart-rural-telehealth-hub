/* eslint react/prop-types: off */
import { useEffect, useRef, useState } from "react";
import axios from "axios";

// WhatsApp-style voice messages in the appointment chat. A participant
// records a short clip only when they press the record button and choose to
// send it; the call itself is never recorded. Clips are played through the
// authenticated API (no public URL): VoiceNotePlayer fetches the bytes with
// the viewer's own token and plays them from a local object URL.
//
// `tx` translates the English text (meetingText.js or the app's dictionary).

export const maxVoiceSeconds = 120;

const preferredTypes = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"];

const pickMimeType = () => {
  if (typeof MediaRecorder === "undefined") return null;
  if (typeof MediaRecorder.isTypeSupported !== "function") return "";
  return preferredTypes.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
};

export const formatClock = (seconds) => {
  const whole = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

const MicIcon = () => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
  </svg>
);

const PlayIcon = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
    <path d="M8 5v14l11-7z" />
  </svg>
);

// Records one clip, lets the sender listen back, then send or delete it.
// onSend(blob, durationSeconds) returns a promise; it rejects on failure.
export const VoiceRecorder = ({ disabled, onSend, onError, tx }) => {
  const [state, setState] = useState("idle"); // idle | recording | review | sending
  const [elapsed, setElapsed] = useState(0);
  const [clip, setClip] = useState(null); // { blob, url, seconds }
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const startedRef = useRef(0);
  const discardRef = useRef(false);

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    clearInterval(timerRef.current);
  };

  useEffect(
    () => () => {
      discardRef.current = true;
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      stopTracks();
    },
    []
  );

  useEffect(() => () => clip && URL.revokeObjectURL(clip.url), [clip]);

  const stop = () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };

  const start = async () => {
    const mimeType = pickMimeType();
    if (mimeType === null || !navigator.mediaDevices?.getUserMedia) {
      onError?.(tx("This browser cannot record voice messages."));
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      onError?.(tx("Allow microphone access to record a voice message."));
      return;
    }
    streamRef.current = stream;
    const recorder = new MediaRecorder(stream, {
      ...(mimeType ? { mimeType } : {}),
      audioBitsPerSecond: 32000,
    });
    const chunks = [];
    discardRef.current = false;
    recorder.ondataavailable = (event) => {
      if (event.data?.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
      stopTracks();
      const seconds = Math.min(maxVoiceSeconds, Math.max(1, Math.round((Date.now() - startedRef.current) / 1000)));
      if (discardRef.current || !chunks.length) {
        setState("idle");
        return;
      }
      const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" });
      setClip({ blob, url: URL.createObjectURL(blob), seconds });
      setState("review");
    };
    recorderRef.current = recorder;
    startedRef.current = Date.now();
    setElapsed(0);
    recorder.start();
    setState("recording");
    timerRef.current = setInterval(() => {
      const seconds = (Date.now() - startedRef.current) / 1000;
      setElapsed(seconds);
      if (seconds >= maxVoiceSeconds) {
        onError?.(tx("Voice messages can be up to 2 minutes long."));
        stop();
      }
    }, 250);
  };

  const discard = () => {
    if (state === "recording") {
      discardRef.current = true;
      stop();
    }
    setClip(null);
    setState("idle");
  };

  const send = async () => {
    if (!clip) return;
    setState("sending");
    try {
      await onSend(clip.blob, clip.seconds);
      setClip(null);
      setState("idle");
    } catch {
      setState("review");
    }
  };

  if (state === "idle") {
    return (
      <button
        type="button"
        onClick={start}
        disabled={disabled}
        title={tx("Record voice message")}
        aria-label={tx("Record voice message")}
        className="inline-flex h-10 w-10 items-center justify-center rounded-full border text-primary hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <MicIcon />
      </button>
    );
  }

  if (state === "recording") {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm" role="status">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-600" aria-hidden="true" />
        <span className="font-medium text-rose-700">
          {tx("Recording")} {formatClock(elapsed)} / {formatClock(maxVoiceSeconds)}
        </span>
        <button type="button" onClick={discard} className="rounded border bg-white px-3 py-1">
          {tx("Delete")}
        </button>
        <button type="button" onClick={stop} className="rounded bg-rose-600 px-3 py-1 text-white">
          {tx("Stop")}
        </button>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border bg-gray-50 px-3 py-2 text-sm">
      <audio controls src={clip?.url} className="h-9 max-w-full flex-1" aria-label={tx("Voice message")} />
      <span className="text-gray-600">{formatClock(clip?.seconds)}</span>
      <button type="button" onClick={discard} disabled={state === "sending"} className="rounded border bg-white px-3 py-1 disabled:opacity-50">
        {tx("Delete")}
      </button>
      <button
        type="button"
        onClick={send}
        disabled={state === "sending" || disabled}
        className="rounded bg-primary px-3 py-1 text-white disabled:opacity-50"
      >
        {state === "sending" ? tx("Sending...") : tx("Send voice message")}
      </button>
    </div>
  );
};

// Plays one clip. Nothing is downloaded until the viewer presses play.
export const VoiceNotePlayer = ({ backendUrl, appointmentId, voice, authHeaders, tx }) => {
  const [state, setState] = useState("idle"); // idle | loading | ready | error
  const [url, setUrl] = useState("");

  useEffect(() => () => url && URL.revokeObjectURL(url), [url]);

  const load = async () => {
    setState("loading");
    try {
      const response = await axios.get(
        `${backendUrl}/api/meeting/${appointmentId}/voice-notes/${voice.id}`,
        { headers: authHeaders, responseType: "blob" }
      );
      setUrl(URL.createObjectURL(response.data));
      setState("ready");
    } catch {
      setState("error");
    }
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      {state === "ready" ? (
        <audio controls autoPlay src={url} className="h-9 max-w-full" aria-label={tx("Voice message")} />
      ) : (
        <button
          type="button"
          onClick={load}
          disabled={state === "loading"}
          className="inline-flex items-center gap-2 rounded-full border bg-white px-3 py-1.5 text-primary hover:bg-primary/10 disabled:opacity-60"
        >
          <PlayIcon />
          {state === "loading" ? tx("Loading...") : tx("Play voice message")}
          <span className="text-gray-500">{formatClock(voice.durationSeconds)}</span>
        </button>
      )}
      {state === "error" && <span className="text-rose-700">{tx("This voice message could not be played.")}</span>}
    </div>
  );
};
