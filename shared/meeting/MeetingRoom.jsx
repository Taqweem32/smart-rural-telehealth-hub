/* eslint react/prop-types: off */
import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { io } from "socket.io-client";
import { meetingUrdu } from "./meetingText.js";
import { VoiceNotePlayer, VoiceRecorder } from "./VoiceNote.jsx";

// The online visit screen used by the patient app and the staff portal
// (Phase 4B). One copy replaces the two drifted screens.
//
// - Waiting room: camera / microphone check and device choice before joining.
// - Connection status: the room (socket) and the call (WebRTC) separately.
// - Reconnection: socket.io reconnects and rejoins; a broken call restarts
//   ICE (the doctor makes offers, the patient asks for a restart) and falls
//   back to a fresh call.
// - ICE servers (incl. TURN credentials) come from the API, never the bundle.
//
// Props: appointmentId, backendUrl, authHeaders ({ token } or { dToken }),
// socketAuth ({ token } or { dtoken }), onExit(), and the app's
// language helpers t, tm, language.

const visitMinutes = 30;
const restartDelayMs = 3000;
const restartGapMs = 5000;
const maxRestarts = 4;

const formatTime = (value, language) =>
  new Date(value).toLocaleTimeString(language === "ur" ? "ur-PK" : "en-PK", {
    hour: "2-digit",
    minute: "2-digit",
  });

const initials = (name = "") =>
  name
    .replace(/^dr\.?\s+/i, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "?";

const MeetingRoom = ({
  appointmentId,
  backendUrl,
  authHeaders,
  socketAuth,
  onExit,
  t,
  tm,
  language,
}) => {
  const tx = useCallback(
    (text) => (language === "ur" ? meetingUrdu[text] || t(text) : text),
    [language, t]
  );

  // Screen: loading | error | lobby | room | replaced | ended
  const [phase, setPhase] = useState("loading");
  const [loadError, setLoadError] = useState(null);
  const [appointment, setAppointment] = useState(null);
  const [role, setRole] = useState(null);
  const [relay, setRelay] = useState("none");
  const [messages, setMessages] = useState([]);
  const [chatText, setChatText] = useState("");
  const [notice, setNotice] = useState(null);

  const [mediaReady, setMediaReady] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [audioOn, setAudioOn] = useState(true);
  const [videoOn, setVideoOn] = useState(true);
  const [devices, setDevices] = useState({ audio: [], video: [] });
  const [selected, setSelected] = useState({ audio: "", video: "" });
  const [micLevel, setMicLevel] = useState(0);

  const [socketState, setSocketState] = useState("idle");
  const [joined, setJoined] = useState(false);
  const [peerPresent, setPeerPresent] = useState(false);
  const [peerState, setPeerState] = useState("none");
  const [peerDropped, setPeerDropped] = useState(false);
  const [remoteMedia, setRemoteMedia] = useState({ audio: true, video: true });
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [isSending, setIsSending] = useState(false);
  const [isEnding, setIsEnding] = useState(false);

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const messagesEndRef = useRef(null);
  const localStreamRef = useRef(null);
  const pcRef = useRef(null);
  const socketRef = useRef(null);
  const iceRef = useRef({ iceServers: [], relay: "none", expiresAt: null });
  const roleRef = useRef(null);
  const appointmentRef = useRef(null);
  const pendingCandidatesRef = useRef([]);
  const signalQueueRef = useRef(Promise.resolve());
  const restartRef = useRef({ timer: null, last: 0, count: 0 });
  const mediaStateRef = useRef({ audio: true, video: true });
  const meterRef = useRef({ context: null, frame: 0 });
  const mountedRef = useRef(true);

  const isAudioVisit = appointment?.consultationType === "audio";
  const counterpart = role === "doctor" ? "patient" : "doctor";
  const counterpartName =
    role === "doctor"
      ? appointment?.patientProfile?.kind === "dependent"
        ? appointment.patientProfile.name
        : appointment?.userData?.name
      : appointment?.docData?.name;

  // ---------- media ----------

  const stopMeter = () => {
    cancelAnimationFrame(meterRef.current.frame);
    meterRef.current.context?.close().catch(() => {});
    meterRef.current = { context: null, frame: 0 };
    setMicLevel(0);
  };

  const startMeter = (stream) => {
    stopMeter();
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass || !stream.getAudioTracks().length) return;
    try {
      const context = new AudioContextClass();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
        setMicLevel(Math.min(1, Math.sqrt(sum / samples.length) * 4));
        meterRef.current.frame = requestAnimationFrame(tick);
      };
      meterRef.current = { context, frame: requestAnimationFrame(tick) };
    } catch {
      // The level meter is a convenience only.
    }
  };

  const showLocal = () => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
  };

  const listDevices = async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevices({
        audio: all.filter((item) => item.kind === "audioinput" && item.deviceId),
        video: all.filter((item) => item.kind === "videoinput" && item.deviceId),
      });
      const stream = localStreamRef.current;
      setSelected({
        audio: stream?.getAudioTracks()[0]?.getSettings?.().deviceId || "",
        video: stream?.getVideoTracks()[0]?.getSettings?.().deviceId || "",
      });
    } catch {
      setDevices({ audio: [], video: [] });
    }
  };

  const requestMedia = async (audioVisit) => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    setMediaReady(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError("This browser cannot use a camera or microphone. Chat still works.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: !audioVisit,
        audio: true,
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      localStreamRef.current = stream;
      stream.getAudioTracks().forEach((track) => {
        track.enabled = mediaStateRef.current.audio;
      });
      stream.getVideoTracks().forEach((track) => {
        track.enabled = mediaStateRef.current.video;
      });
      setMediaError("");
      setMediaReady(true);
      showLocal();
      startMeter(stream);
      listDevices();
    } catch (error) {
      setMediaError(
        error?.name === "NotAllowedError"
          ? "Camera or microphone access was denied. Allow it in the browser's site settings and try again. Chat still works."
          : "No camera or microphone could be started. Check that one is connected and not used by another app. Chat still works."
      );
    }
  };

  // What the other side actually receives: off when muted or when there is
  // no camera / microphone at all.
  const sendMediaState = () => {
    const stream = localStreamRef.current;
    socketRef.current?.emit("meeting:media-state", {
      data: {
        audio: mediaStateRef.current.audio && Boolean(stream?.getAudioTracks().length),
        video: mediaStateRef.current.video && Boolean(stream?.getVideoTracks().length),
      },
    });
  };

  const toggle = (kind) => {
    const next = !mediaStateRef.current[kind];
    mediaStateRef.current = { ...mediaStateRef.current, [kind]: next };
    localStreamRef.current
      ?.getTracks()
      .filter((track) => track.kind === kind)
      .forEach((track) => {
        track.enabled = next;
      });
    if (kind === "audio") setAudioOn(next);
    else setVideoOn(next);
    sendMediaState();
  };

  const switchDevice = async (kind, deviceId) => {
    const stream = localStreamRef.current;
    if (!stream || !deviceId) return;
    try {
      const fresh = await navigator.mediaDevices.getUserMedia(
        kind === "audio"
          ? { audio: { deviceId: { exact: deviceId } } }
          : { video: { deviceId: { exact: deviceId } } }
      );
      const [track] = fresh.getTracks();
      track.enabled = mediaStateRef.current[kind];
      stream
        .getTracks()
        .filter((item) => item.kind === kind)
        .forEach((item) => {
          stream.removeTrack(item);
          item.stop();
        });
      stream.addTrack(track);
      const sender = pcRef.current
        ?.getSenders()
        .find((item) => item.track?.kind === kind || item.track === null);
      if (sender) await sender.replaceTrack(track);
      setSelected((current) => ({ ...current, [kind]: deviceId }));
      showLocal();
      if (kind === "audio") startMeter(stream);
    } catch {
      setNotice({ message: tx("That device could not be started.") });
    }
  };

  // ---------- call (WebRTC) ----------

  const queueSignal = (task) => {
    signalQueueRef.current = signalQueueRef.current
      .then(task)
      .catch((error) => console.error(error));
    return signalQueueRef.current;
  };

  const closePeer = () => {
    clearTimeout(restartRef.current.timer);
    const pc = pcRef.current;
    pcRef.current = null;
    pendingCandidatesRef.current = [];
    if (pc) {
      pc.onconnectionstatechange = null;
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.close();
    }
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    setHasRemoteVideo(false);
  };

  const flushCandidates = async (pc) => {
    const queued = pendingCandidatesRef.current;
    pendingCandidatesRef.current = [];
    for (const candidate of queued) {
      await pc.addIceCandidate(candidate).catch(() => {});
    }
  };

  const refreshIceIfNeeded = async () => {
    const { relay: kind, expiresAt } = iceRef.current;
    if (kind !== "temporary" || !expiresAt) return;
    if (new Date(expiresAt).getTime() - Date.now() > 5 * 60 * 1000) return;
    try {
      const { data } = await axios.get(
        `${backendUrl}/api/meeting/${appointmentId}/ice-servers`,
        { headers: authHeaders }
      );
      if (data.success) {
        iceRef.current = data.ice;
        pcRef.current?.setConfiguration?.({ iceServers: data.ice.iceServers });
      }
    } catch {
      // Keep the old servers; the restart may still succeed without a relay.
    }
  };

  // Called on "failed", or after "disconnected" did not recover.
  const requestRestart = () => {
    const state = restartRef.current;
    // A failed call raises no further events by itself, so check again later.
    const checkAgain = (delay) => {
      clearTimeout(state.timer);
      state.timer = setTimeout(() => {
        const pc = pcRef.current;
        if (pc && pc.connectionState !== "connected") requestRestart();
      }, delay);
    };
    const sinceLast = Date.now() - state.last;
    if (sinceLast < restartGapMs) {
      checkAgain(restartGapMs - sinceLast + 100);
      return;
    }
    if (state.count >= maxRestarts) {
      setPeerState("failed");
      return;
    }
    state.last = Date.now();
    state.count += 1;
    if (roleRef.current === "doctor") restartCall();
    else socketRef.current?.emit("meeting:restart-ice");
    checkAgain(restartGapMs + 1000);
  };

  const makePeer = () => {
    const pc = new RTCPeerConnection({ iceServers: iceRef.current.iceServers });
    const stream = localStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    } else {
      // No camera or microphone here: still receive the other side.
      pc.addTransceiver("audio", { direction: "recvonly" });
      if (appointmentRef.current?.consultationType !== "audio") {
        pc.addTransceiver("video", { direction: "recvonly" });
      }
    }
    pc.ontrack = ({ streams, track }) => {
      const remote = streams[0] || new MediaStream([track]);
      if (remoteVideoRef.current && remoteVideoRef.current.srcObject !== remote) {
        remoteVideoRef.current.srcObject = remote;
      }
      if (track.kind === "video") setHasRemoteVideo(true);
    };
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) socketRef.current?.emit("meeting:ice-candidate", { data: candidate });
    };
    pc.onconnectionstatechange = () => {
      if (pcRef.current !== pc) return;
      const state = pc.connectionState;
      clearTimeout(restartRef.current.timer);
      if (state === "connected") {
        restartRef.current.count = 0;
        setPeerState("connected");
      } else if (state === "connecting" || state === "new") {
        setPeerState((current) => (current === "unstable" ? current : "connecting"));
      } else if (state === "disconnected") {
        setPeerState("unstable");
        restartRef.current.timer = setTimeout(() => {
          if (pcRef.current === pc && pc.connectionState === "disconnected") requestRestart();
        }, restartDelayMs);
      } else if (state === "failed") {
        setPeerState("unstable");
        requestRestart();
      }
    };
    pcRef.current = pc;
    setPeerState("connecting");
    return pc;
  };

  // Doctor side: a completely new call (first connection or after a rejoin).
  const startCall = () =>
    queueSignal(async () => {
      if (!socketRef.current) return;
      closePeer();
      const pc = makePeer();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socketRef.current.emit("meeting:offer", { data: offer });
    });

  // Doctor side: keep the call, find a new network path (ICE restart).
  const restartCall = () =>
    queueSignal(async () => {
      const pc = pcRef.current;
      if (!pc || pc.connectionState === "closed") {
        // Queued after this task; never awaited here (that would wait on itself).
        startCall();
        return;
      }
      if (pc.signalingState !== "stable") return;
      await refreshIceIfNeeded();
      const offer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(offer);
      socketRef.current?.emit("meeting:offer", { data: offer, restart: true });
    });

  const answerOffer = (offer, restart) =>
    queueSignal(async () => {
      let pc = pcRef.current;
      if (!restart || !pc || pc.connectionState === "closed") {
        closePeer();
        pc = makePeer();
      }
      await pc.setRemoteDescription(offer);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socketRef.current?.emit("meeting:answer", { data: answer });
      await flushCandidates(pc);
    });

  // ---------- room (socket) ----------

  const handleJoinResult = (result) => {
    if (!mountedRef.current) return;
    if (!result?.success) {
      setJoined(false);
      setNotice(result);
      return;
    }
    setJoined(true);
    setNotice(null);
    const otherHere = result.peers.some((peer) => peer.role !== result.role);
    setPeerPresent(otherHere);
    sendMediaState();
    if (result.role === "doctor" && otherHere) startCall();
  };

  const emitJoin = () => {
    socketRef.current?.emit("meeting:join", { appointmentId }, handleJoinResult);
  };

  const connectRoom = () => {
    if (socketRef.current) {
      socketRef.current.connect();
      return;
    }
    const socket = io(backendUrl, {
      autoConnect: false,
      auth: socketAuth,
      reconnectionDelayMax: 5000,
    });
    socketRef.current = socket;
    setSocketState("connecting");

    socket.on("connect", () => {
      setSocketState("connected");
      emitJoin();
    });
    socket.on("disconnect", (reason) => {
      setJoined(false);
      setSocketState(reason === "io client disconnect" ? "idle" : "reconnecting");
    });
    socket.on("connect_error", (error) => {
      // The server refused the connection (e.g. the session ended): socket.io
      // does not retry these.
      if (!socket.active) {
        setSocketState("refused");
        setNotice({ message: error.message });
      } else {
        setSocketState("reconnecting");
      }
    });
    socket.on("meeting:participant-joined", () => {
      setPeerPresent(true);
      setPeerDropped(false);
      setRemoteMedia({ audio: true, video: true });
      sendMediaState();
      if (roleRef.current === "doctor") startCall();
    });
    socket.on("meeting:participant-left", (payload) => {
      if (payload?.reason === "disconnected") {
        // Keep the call: the other side may come straight back.
        setPeerDropped(true);
        return;
      }
      closePeer();
      setPeerPresent(false);
      setPeerDropped(false);
      setPeerState("none");
    });
    socket.on("meeting:offer", ({ data, restart }) => answerOffer(data, restart === true));
    socket.on("meeting:answer", ({ data }) =>
      queueSignal(async () => {
        const pc = pcRef.current;
        if (!pc || pc.signalingState !== "have-local-offer") return;
        await pc.setRemoteDescription(data);
        await flushCandidates(pc);
      })
    );
    socket.on("meeting:ice-candidate", ({ data }) =>
      queueSignal(async () => {
        const pc = pcRef.current;
        if (pc?.remoteDescription) await pc.addIceCandidate(data).catch(() => {});
        else pendingCandidatesRef.current.push(data);
      })
    );
    socket.on("meeting:restart-ice", () => {
      if (roleRef.current === "doctor") restartCall();
    });
    socket.on("meeting:media-state", ({ data }) =>
      setRemoteMedia({ audio: data?.audio !== false, video: data?.video !== false })
    );
    socket.on("meeting:ended", () => {
      setPhase("ended");
      closePeer();
      socket.disconnect();
      setTimeout(() => mountedRef.current && onExit(), 2500);
    });
    socket.on("meeting:replaced", () => {
      closePeer();
      setPhase("replaced");
      setJoined(false);
      socket.disconnect();
    });
    socket.on("meeting:message", (message) =>
      setMessages((current) =>
        current.some((item) => item._id === message._id) ? current : [...current, message]
      )
    );
    socket.on("meeting:error", (payload) => setNotice(payload));
    socket.connect();
  };

  // Leave and join again, e.g. after the camera was allowed mid-visit, so the
  // other side receives the new tracks in a fresh call.
  const rejoin = () => {
    closePeer();
    setPeerPresent(false);
    setPeerDropped(false);
    setPeerState("none");
    socketRef.current?.emit("meeting:leave");
    emitJoin();
  };

  const joinVisit = () => {
    stopMeter();
    setPhase("room");
    connectRoom();
  };

  const useThisWindow = () => {
    setPhase("room");
    connectRoom();
  };

  // ---------- load ----------

  useEffect(() => {
    mountedRef.current = true;
    window.scrollTo(0, 0);
    const load = async () => {
      try {
        const { data } = await axios.get(`${backendUrl}/api/meeting/${appointmentId}`, {
          headers: authHeaders,
        });
        if (!mountedRef.current) return;
        if (!data.success) {
          setLoadError(data);
          setPhase("error");
          return;
        }
        appointmentRef.current = data.appointment;
        roleRef.current = data.role;
        iceRef.current = data.ice || { iceServers: [], relay: "none", expiresAt: null };
        setAppointment(data.appointment);
        setRole(data.role);
        setRelay(iceRef.current.relay);
        setMessages(data.messages || []);
        if (data.appointment.consultationType === "audio") {
          mediaStateRef.current = { audio: true, video: false };
          setVideoOn(false);
        }
        setPhase("lobby");
        requestMedia(data.appointment.consultationType === "audio");
      } catch (error) {
        console.error(error);
        if (mountedRef.current) {
          setLoadError(error.response?.data || { message: tx("Could not load this appointment.") });
          setPhase("error");
        }
      }
    };
    load();
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      stopMeter();
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket) {
        socket.emit("meeting:leave");
        socket.removeAllListeners();
        socket.disconnect();
      }
      closePeer();
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    };
    // The screen is set up once per appointment; the auth values do not
    // change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointmentId, backendUrl]);

  // Back online: if the call broke meanwhile, try again at once.
  useEffect(() => {
    if (online && (peerState === "unstable" || peerState === "failed") && joined) {
      restartRef.current.last = 0;
      if (peerState === "failed") restartRef.current.count = 0;
      requestRestart();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  useEffect(() => {
    showLocal();
  }, [phase, mediaReady]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // ---------- chat, files, end ----------

  const canChat = joined && socketState === "connected";

  const sendMessage = (event) => {
    event.preventDefault();
    if (!chatText.trim() || !canChat) return;
    socketRef.current.emit("meeting:chat", { text: chatText }, (result) => {
      if (result.success) setChatText("");
      else setNotice(result);
    });
  };

  const sendAttachment = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !canChat) return;
    const formData = new FormData();
    formData.append("file", file);
    setIsSending(true);
    try {
      await axios.post(`${backendUrl}/api/meeting/${appointmentId}/attachments`, formData, {
        headers: { ...authHeaders, "Content-Type": "multipart/form-data" },
      });
    } catch (error) {
      console.error(error);
      setNotice(error.response?.data || { message: tx("File upload failed.") });
    } finally {
      setIsSending(false);
    }
  };

  // A voice message the participant chose to record (the call is not
  // recorded). The server broadcasts it back as a normal chat message.
  const sendVoiceNote = async (blob, seconds) => {
    const formData = new FormData();
    formData.append("duration", String(seconds));
    const extension = blob.type.includes("ogg") ? "ogg" : blob.type.includes("mp4") ? "m4a" : "webm";
    formData.append("audio", blob, `voice-message.${extension}`);
    try {
      await axios.post(`${backendUrl}/api/meeting/${appointmentId}/voice-notes`, formData, {
        headers: { ...authHeaders, "Content-Type": "multipart/form-data" },
      });
    } catch (error) {
      console.error(error);
      setNotice(error.response?.data || { message: tx("Voice message could not be sent.") });
      throw error;
    }
  };

  const endMeeting = () => {
    if (!canChat || isEnding) return;
    if (!window.confirm(tx("End this meeting for both participants?"))) return;
    setIsEnding(true);
    socketRef.current.emit("meeting:end", {}, (result) => {
      if (result.success) onExit();
      else {
        setIsEnding(false);
        setNotice(result);
      }
    });
  };

  // ---------- view ----------

  if (phase === "loading") {
    return <p className="py-8 text-gray-700">{tx("Loading appointment...")}</p>;
  }
  if (phase === "error") {
    return (
      <section className="py-8">
        <p role="alert" className="rounded-lg bg-rose-50 p-4 text-rose-800">
          {tm(loadError)}
        </p>
        <button type="button" onClick={onExit} className="mt-4 rounded border px-4 py-2">
          {tx("Back to appointments")}
        </button>
      </section>
    );
  }

  const startsAt = appointment.scheduledAt ? new Date(appointment.scheduledAt) : null;
  const endsAt = startsAt ? new Date(startsAt.getTime() + visitMinutes * 60 * 1000) : null;
  const waitingText =
    counterpart === "doctor"
      ? "Waiting for the doctor to join..."
      : "Waiting for the patient to join...";

  let status = { tone: "info", text: tx("Joining the visit...") };
  if (!online) status = { tone: "warn", text: tx("You are offline. Reconnecting when your internet is back...") };
  else if (socketState === "refused") status = { tone: "error", text: tm(notice) };
  else if (socketState === "reconnecting") status = { tone: "warn", text: tx("Connection to the visit lost. Reconnecting...") };
  else if (!joined) status = notice ? { tone: "error", text: tm(notice) } : status;
  else if (!peerPresent) status = { tone: "info", text: tx(waitingText) };
  else if (peerDropped)
    status = {
      tone: "warn",
      text: tx(
        counterpart === "doctor"
          ? "The doctor's connection dropped. Waiting for them to reconnect..."
          : "The patient's connection dropped. Waiting for them to reconnect..."
      ),
    };
  else if (peerState === "connected") status = { tone: "ok", text: tx("Connected") };
  else if (peerState === "unstable") status = { tone: "warn", text: tx("Connection unstable. Trying to reconnect the call...") };
  else if (peerState === "failed")
    status = {
      tone: "error",
      text:
        tx("The call could not connect. Check your internet connection.") +
        (relay === "none"
          ? ` ${tx("This network may block direct calls, and no relay (TURN) server is set up.")}`
          : ""),
    };
  else status = { tone: "info", text: tx("Connecting the call...") };

  const toneClass = {
    ok: "bg-emerald-50 text-emerald-800 border-emerald-200",
    info: "bg-sky-50 text-sky-800 border-sky-200",
    warn: "bg-amber-50 text-amber-800 border-amber-200",
    error: "bg-rose-50 text-rose-800 border-rose-200",
  }[status.tone];

  const header = (
    <header>
      <h1 className="text-2xl font-semibold">
        {tx(isAudioVisit ? "Audio visit" : "Video visit")}
        {appointment.isInstant ? ` · ${tx("Instant")}` : ""}
      </h1>
      <p className="mt-1 text-sm text-gray-600">
        {tx(counterpart === "doctor" ? "Doctor" : "Patient")}: {counterpartName || "-"}
        {startsAt && (
          <>
            {" · "}
            {tx("Starts")} {formatTime(startsAt, language)} · {tx("Visit time ends")}{" "}
            {formatTime(endsAt, language)}
          </>
        )}
      </p>
    </header>
  );

  const deviceControls = (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => toggle("audio")}
        disabled={!mediaReady}
        aria-pressed={!audioOn}
        className={`rounded border px-4 py-2 text-sm disabled:opacity-50 ${audioOn ? "" : "border-rose-300 bg-rose-50 text-rose-700"}`}
      >
        {tx(audioOn ? "Mute microphone" : "Unmute microphone")}
      </button>
      {!isAudioVisit && (
        <button
          type="button"
          onClick={() => toggle("video")}
          disabled={!mediaReady}
          aria-pressed={!videoOn}
          className={`rounded border px-4 py-2 text-sm disabled:opacity-50 ${videoOn ? "" : "border-rose-300 bg-rose-50 text-rose-700"}`}
        >
          {tx(videoOn ? "Turn camera off" : "Turn camera on")}
        </button>
      )}
      {devices.audio.length > 1 && (
        <label className="text-sm">
          <span className="sr-only">{tx("Microphone")}</span>
          <select
            value={selected.audio}
            onChange={(event) => switchDevice("audio", event.target.value)}
            className="max-w-[14rem] rounded border px-2 py-2"
            aria-label={tx("Microphone")}
          >
            {devices.audio.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label || `${tx("Microphone")} ${index + 1}`}
              </option>
            ))}
          </select>
        </label>
      )}
      {!isAudioVisit && devices.video.length > 1 && (
        <label className="text-sm">
          <span className="sr-only">{tx("Camera")}</span>
          <select
            value={selected.video}
            onChange={(event) => switchDevice("video", event.target.value)}
            className="max-w-[14rem] rounded border px-2 py-2"
            aria-label={tx("Camera")}
          >
            {devices.video.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label || `${tx("Camera")} ${index + 1}`}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );

  const mediaProblem = mediaError && (
    <div role="alert" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
      <p>{tx(mediaError)}</p>
      <button
        type="button"
        onClick={async () => {
          await requestMedia(isAudioVisit);
          if (phase === "room" && localStreamRef.current && joined) rejoin();
        }}
        className="mt-2 rounded border border-amber-300 bg-white px-3 py-1"
      >
        {tx("Try camera and microphone again")}
      </button>
    </div>
  );

  const localTile = (
    <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-gray-800">
      <video
        ref={localVideoRef}
        autoPlay
        muted
        playsInline
        className={`h-full w-full object-cover ${!isAudioVisit && videoOn && mediaReady ? "" : "invisible"}`}
      />
      {(isAudioVisit || !videoOn || !mediaReady) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-white">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-600 text-lg font-semibold">
            {tx("You")}
          </span>
          <span className="mt-2 text-xs text-gray-300">
            {tx(!mediaReady ? "No camera or microphone" : isAudioVisit ? "Audio only" : "Camera off")}
          </span>
        </div>
      )}
      <span className="absolute bottom-2 left-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">
        {tx("You")}
        {!audioOn && ` · ${tx("Muted")}`}
      </span>
    </div>
  );

  if (phase === "lobby") {
    const early = startsAt && startsAt.getTime() > Date.now();
    return (
      <main className="py-6">
        {header}
        <section className="mt-5 grid gap-5 lg:grid-cols-[3fr_2fr]">
          <div>
            {localTile}
            {deviceControls}
            {mediaReady && (
              <div className="mt-3" aria-hidden="true">
                <p className="text-xs text-gray-600">{tx("Microphone level")}</p>
                <div className="mt-1 h-2 w-full max-w-xs overflow-hidden rounded bg-gray-200">
                  <div
                    className="h-full bg-emerald-500 transition-[width] duration-75"
                    style={{ width: `${Math.round(micLevel * 100)}%` }}
                  />
                </div>
              </div>
            )}
            {mediaProblem}
          </div>
          <div className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold">{tx("Waiting room")}</h2>
            <p className="mt-2 text-sm text-gray-700">
              {tx(
                role === "doctor"
                  ? "Check your camera and microphone, then join. The patient sees you once you join."
                  : "Check your camera and microphone, then join. The doctor sees that you are waiting once you join."
              )}
            </p>
            {early && (
              <p className="mt-2 text-sm text-gray-700">
                {tx("The visit starts at")} {formatTime(startsAt, language)}.
              </p>
            )}
            <p className="mt-2 text-xs text-gray-500">
              {tx("Consultations are not recorded.")}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={joinVisit}
                className="rounded bg-primary px-5 py-2 font-medium text-white"
              >
                {tx(mediaReady ? "Join visit" : "Join with chat only")}
              </button>
              <button type="button" onClick={onExit} className="rounded border px-4 py-2">
                {tx("Back")}
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  if (phase === "replaced" || phase === "ended") {
    return (
      <main className="py-8">
        {header}
        <p className="mt-5 rounded-lg bg-gray-50 p-4 text-gray-800">
          {tx(
            phase === "ended"
              ? "The visit has ended."
              : "This visit was opened in another window or tab."
          )}
        </p>
        <div className="mt-4 flex gap-2">
          {phase === "replaced" && (
            <button
              type="button"
              onClick={useThisWindow}
              className="rounded bg-primary px-4 py-2 text-white"
            >
              {tx("Use this window")}
            </button>
          )}
          <button type="button" onClick={onExit} className="rounded border px-4 py-2">
            {tx("Back to appointments")}
          </button>
        </div>
      </main>
    );
  }

  const showRemoteVideo = !isAudioVisit && hasRemoteVideo && remoteMedia.video && peerPresent;

  return (
    <main className="py-6">
      {header}
      <p role="status" aria-live="polite" className={`mt-3 rounded-lg border px-3 py-2 text-sm ${toneClass}`}>
        {status.text}
      </p>
      {joined && notice && <p className="mt-2 text-sm text-rose-700">{tm(notice)}</p>}

      <div className="mt-5 grid gap-5 lg:grid-cols-[2fr_1fr]">
        <section>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-gray-950">
              {/* Always mounted: it also plays the other side's audio. */}
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className={`h-full w-full object-cover ${showRemoteVideo ? "" : "invisible"}`}
              />
              {!showRemoteVideo && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-white">
                  <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gray-700 text-xl font-semibold">
                    {initials(counterpartName)}
                  </span>
                  <span className="mt-2 text-sm text-gray-300">
                    {!peerPresent
                      ? tx(waitingText)
                      : isAudioVisit
                        ? tx("Audio only")
                        : !remoteMedia.video || peerState === "connected"
                          ? tx("Camera off")
                          : tx("Connecting the call...")}
                  </span>
                </div>
              )}
              {peerPresent && (
                <span className="absolute bottom-2 left-2 rounded bg-black/60 px-2 py-0.5 text-xs text-white">
                  {counterpartName}
                  {!remoteMedia.audio && ` · ${tx("Muted")}`}
                </span>
              )}
            </div>
            {localTile}
          </div>
          {deviceControls}
          {mediaProblem}
          <div className="mt-3 flex flex-wrap gap-2">
            {peerState === "failed" && (
              <button
                type="button"
                onClick={() => {
                  clearTimeout(restartRef.current.timer);
                  restartRef.current = { timer: null, last: 0, count: 0 };
                  rejoin();
                }}
                className="rounded border px-4 py-2 text-sm"
              >
                {tx("Try connecting again")}
              </button>
            )}
            <button type="button" onClick={onExit} className="rounded border px-4 py-2 text-sm">
              {tx("Leave visit")}
            </button>
            <button
              type="button"
              onClick={endMeeting}
              disabled={!canChat || isEnding}
              className="rounded border border-rose-300 bg-rose-50 px-4 py-2 text-sm font-medium text-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {tx(isEnding ? "Ending meeting..." : "End meeting for everyone")}
            </button>
          </div>
        </section>

        <section className="flex min-h-[420px] flex-col rounded-xl border bg-white">
          <h2 className="border-b p-4 font-semibold">{tx("Appointment chat")}</h2>
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((message) => (
              <article key={message._id} className="rounded-lg bg-gray-50 p-3">
                <p className="text-xs font-semibold text-gray-600">
                  {message.senderName} · {formatTime(message.createdAt, language)}
                </p>
                {message.text && <p className="mt-1 break-words text-sm">{message.text}</p>}
                {message.attachment?.url && (
                  <a
                    href={message.attachment.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 block text-sm text-primary underline"
                  >
                    {tx("Download")} {message.attachment.name}
                  </a>
                )}
                {message.voice?.id && (
                  <VoiceNotePlayer
                    backendUrl={backendUrl}
                    appointmentId={appointmentId}
                    voice={message.voice}
                    authHeaders={authHeaders}
                    tx={tx}
                  />
                )}
              </article>
            ))}
            <div ref={messagesEndRef} />
          </div>
          <form onSubmit={sendMessage} className="space-y-2 border-t p-3">
            <textarea
              value={chatText}
              onChange={(event) => setChatText(event.target.value)}
              maxLength={4000}
              disabled={!canChat}
              placeholder={tx(counterpart === "doctor" ? "Message the doctor" : "Message the patient")}
              className="w-full resize-none rounded border p-2 text-sm"
              rows={2}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="cursor-pointer text-sm text-primary underline">
                {isSending ? tx("Uploading...") : tx("Attach image or PDF")}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  disabled={!canChat || isSending}
                  onChange={sendAttachment}
                  className="hidden"
                />
              </label>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <VoiceRecorder
                  disabled={!canChat}
                  onSend={sendVoiceNote}
                  onError={(message) => setNotice({ message })}
                  tx={tx}
                />
                <button
                  type="submit"
                  disabled={!canChat || !chatText.trim()}
                  className="rounded bg-primary px-4 py-2 text-white disabled:opacity-50"
                >
                  {tx("Send")}
                </button>
              </div>
            </div>
            <p className="text-xs text-gray-500">
              {tx("Only send a voice message by choice. The call itself is not recorded.")}
            </p>
          </form>
        </section>
      </div>
    </main>
  );
};

export default MeetingRoom;
