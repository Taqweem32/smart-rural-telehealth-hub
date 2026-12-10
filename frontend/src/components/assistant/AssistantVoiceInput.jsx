import { useContext, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { toast } from "react-toastify";
import { Loader2, Mic, Square } from "lucide-react";
import { AppContext } from "../../context/AppContext.jsx";
import { useLanguage } from "../../i18n.jsx";
import { maxVoiceQuestionSeconds, transcribeVoice } from "../../utils/assistant.js";

// Phase A4: ask by voice. Recording starts only when the person presses the
// microphone and stops when they press again (or after one minute). The clip
// is turned into text on the server and put in the message box, where the
// person checks it and presses Send themself. Nothing is sent automatically.
const preferredTypes = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"];
const pickMimeType = () => {
  if (typeof MediaRecorder === "undefined") return null;
  if (typeof MediaRecorder.isTypeSupported !== "function") return "";
  return preferredTypes.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
};

const clock = (seconds) => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

const AssistantVoiceInput = ({ disabled, onText }) => {
  const { t, tm, language } = useLanguage();
  const { backendUrl, token } = useContext(AppContext);
  const [state, setState] = useState("idle"); // idle | recording | working
  const [elapsed, setElapsed] = useState(0);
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

  const stop = () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };

  const upload = async (blob, seconds) => {
    setState("working");
    try {
      const text = await transcribeVoice({ backendUrl, token, blob, seconds, language: language === "ur" ? "ur" : "auto" });
      onText(text);
    } catch (error) {
      toast.error(tm(error));
    } finally {
      setState("idle");
    }
  };

  const start = async () => {
    const mimeType = pickMimeType();
    if (mimeType === null || !navigator.mediaDevices?.getUserMedia) {
      toast.error(t("This browser cannot record voice messages."));
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      toast.error(t("Allow microphone access to record a voice message."));
      return;
    }
    streamRef.current = stream;
    const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
    const chunks = [];
    discardRef.current = false;
    recorder.ondataavailable = (event) => {
      if (event.data?.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
      stopTracks();
      const seconds = Math.min(maxVoiceQuestionSeconds, (Date.now() - startedRef.current) / 1000);
      if (discardRef.current || !chunks.length) {
        setState("idle");
        return;
      }
      if (seconds < 1) {
        setState("idle");
        toast.error(t("Voice questions must be between 1 second and 1 minute long"));
        return;
      }
      upload(new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" }), Math.round(seconds * 10) / 10);
    };
    recorderRef.current = recorder;
    startedRef.current = Date.now();
    setElapsed(0);
    recorder.start();
    setState("recording");
    timerRef.current = setInterval(() => {
      const seconds = (Date.now() - startedRef.current) / 1000;
      setElapsed(seconds);
      if (seconds >= maxVoiceQuestionSeconds) stop();
    }, 250);
  };

  if (state === "recording") {
    return (
      <button
        aria-label={t("Stop and turn into text")}
        className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white"
        onClick={stop}
        title={t("Stop and turn into text")}
        type="button"
      >
        <span className="h-2 w-2 animate-pulse rounded-full bg-white" aria-hidden="true" />
        <span aria-live="polite">{clock(elapsed)}</span>
        <Square aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
    );
  }

  return (
    <button
      aria-label={t(state === "working" ? "Turning your voice into text..." : "Ask by voice")}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-primary-dark disabled:opacity-40"
      disabled={disabled || state === "working"}
      onClick={start}
      title={t(state === "working" ? "Turning your voice into text..." : "Ask by voice")}
      type="button"
    >
      {state === "working" ? <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" /> : <Mic aria-hidden="true" className="h-5 w-5" />}
    </button>
  );
};

AssistantVoiceInput.propTypes = {
  disabled: PropTypes.bool,
  onText: PropTypes.func.isRequired,
};

export default AssistantVoiceInput;
