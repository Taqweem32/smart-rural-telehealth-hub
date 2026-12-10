import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { Link, useParams } from "react-router-dom";
import { AppContext } from "../context/AppContext.jsx";
import { useLanguage } from "../i18n.jsx";
import { VoiceNotePlayer } from "@shared/meeting/VoiceNote.jsx";
import { meetingUrdu } from "@shared/meeting/meetingText.js";

const AppointmentHistory = () => {
  const { t, language } = useLanguage();
  const tx = (text) => (language === "ur" ? meetingUrdu[text] || t(text) : text);
  const { appointmentId } = useParams();
  const { backendUrl, token } = useContext(AppContext);
  const [appointment, setAppointment] = useState(null);
  const [messages, setMessages] = useState([]);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  const loadMessages = useCallback(async (offset, append) => {
    try {
      setError("");
      const { data } = await axios.get(
        `${backendUrl}/api/meeting/${appointmentId}/history`,
        { headers: { token }, params: { offset } }
      );
      setAppointment(data.appointment);
      setMessages((current) =>
        append ? [...current, ...data.messages] : data.messages
      );
      setNextOffset(data.nextOffset);
      setHasMore(data.hasMore);
    } catch (requestError) {
      console.error(requestError);
      setError(
        t(requestError.response?.data?.message || requestError.message)
      );
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [appointmentId, backendUrl, t, token]);

  useEffect(() => {
    if (token) loadMessages(0, false);
    else {
      setLoading(false);
      setError(t("Log in to view this appointment history."));
    }
  }, [loadMessages, token, t]);

  const formatMessageTime = (date) =>
    new Date(date).toLocaleString(language === "ur" ? "ur-PK" : "en-PK", {
      dateStyle: "medium",
      timeStyle: "short",
    });

  return (
    <main className="mx-auto max-w-4xl pb-16">
      <Link
        className="mb-5 inline-flex text-sm font-medium text-primary hover:underline"
        to="/my-appointments"
      >
        {t("Back to my appointments")}
      </Link>
      <section className="hms-surface p-5 sm:p-8">
        <p className="hms-eyebrow">{t("Your care, in one place")}</p>
        <h1 className="hms-section-title mt-1">{t("Visit conversation")}</h1>
        {appointment && (
          <p className="mt-2 text-sm text-slate-500">
            {appointment.docData.name}
            {appointment.slotDate
              ? ` · ${appointment.slotDate.replaceAll("_", "/")} ${appointment.slotTime || ""}`
              : ""}
          </p>
        )}
        {error && (
          <p className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {error}
          </p>
        )}
        {loading ? (
          <p className="py-12 text-center text-sm text-slate-500">
            {t("Loading visit history...")}
          </p>
        ) : !error && messages.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-500">
            {t("No conversation messages were saved for this visit.")}
          </p>
        ) : (
          !error && (
            <div className="mt-6 space-y-4">
              {messages.map((message) => (
                <article
                  className="rounded-2xl border border-slate-100 bg-slate-50 p-4"
                  key={message._id}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-semibold text-ink">
                      {message.senderName} ·{" "}
                      {t(
                        message.senderRole === "doctor" ? "Doctor" : "Patient"
                      )}
                    </p>
                    <time className="text-xs text-slate-400">
                      {formatMessageTime(message.createdAt)}
                    </time>
                  </div>
                  {message.text && (
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                      {message.text}
                    </p>
                  )}
                  {message.attachment && (
                    <a
                      className="mt-3 inline-flex text-sm font-medium text-primary hover:underline"
                      href={message.attachment.url}
                      rel="noreferrer"
                      target="_blank"
                    >
                      {t("Download")} · {message.attachment.name}
                    </a>
                  )}
                  {message.voice?.id && (
                    <VoiceNotePlayer
                      backendUrl={backendUrl}
                      appointmentId={appointmentId}
                      voice={message.voice}
                      authHeaders={{ token }}
                      tx={tx}
                    />
                  )}
                </article>
              ))}
              {hasMore && (
                <button
                  className="hms-button-secondary w-full"
                  disabled={loadingMore}
                  onClick={() => {
                    setLoadingMore(true);
                    loadMessages(nextOffset, true);
                  }}
                  type="button"
                >
                  {loadingMore ? t("Loading...") : t("Load more messages")}
                </button>
              )}
            </div>
          )
        )}
      </section>
    </main>
  );
};

export default AppointmentHistory;
