/* eslint react/prop-types: off */
import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { notificationTitle, notificationUrdu } from "./notificationText.js";

// Phase 7A. In-app notification bell, shared by the patient app and the
// doctor portal. Each app passes its API path, auth header and language
// helpers. The unread count refreshes every minute while the page is visible.
const refreshMs = 60 * 1000;

const formatWhen = (value, timeZone, language) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const options = { dateStyle: "medium", timeStyle: "short" };
  const locale = language === "ur" ? "ur-PK" : "en-PK";
  try {
    return date.toLocaleString(locale, timeZone ? { ...options, timeZone } : options);
  } catch {
    return date.toLocaleString(locale, options);
  }
};

const BellIcon = () => (
  <svg aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </svg>
);

const NotificationBell = ({ backendUrl, apiPath, headers, language, t, onOpenLink, audience = "patient" }) => {
  const tx = useCallback(
    (text) => (language === "ur" ? notificationUrdu[text] || t(text) : text),
    [language, t]
  );
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [channels, setChannels] = useState(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const panelRef = useRef(null);
  const headerKey = JSON.stringify(headers);

  const load = useCallback(
    async ({ before, append = false } = {}) => {
      setLoading(true);
      try {
        const { data } = await axios.get(backendUrl + apiPath, {
          headers: JSON.parse(headerKey),
          params: { limit: 10, ...(before ? { before } : {}) },
        });
        if (data?.success) {
          setUnread(data.unread || 0);
          setHasMore(Boolean(data.hasMore));
          setChannels(data.channels || null);
          setItems((current) => (append && current ? [...current, ...data.notifications] : data.notifications));
          setFailed(false);
        }
      } catch {
        setFailed(true);
      } finally {
        setLoading(false);
      }
    },
    [backendUrl, apiPath, headerKey]
  );

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, refreshMs);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === "Escape" && setOpen(false);
    const onClick = (event) => {
      if (panelRef.current && !panelRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  const markRead = async (body) => {
    try {
      const { data } = await axios.post(backendUrl + apiPath + "/read", body, {
        headers: JSON.parse(headerKey),
      });
      if (data?.success) {
        setUnread(data.unread || 0);
        setItems((current) =>
          (current || []).map((item) =>
            body.all || body.ids.includes(item._id) ? { ...item, read: true } : item
          )
        );
      }
    } catch {
      // The next refresh shows the real state.
    }
  };

  const openItem = (item) => {
    if (!item.read) markRead({ ids: [item._id] });
    setOpen(false);
    if (item.link) onOpenLink(item.link);
  };

  const toggle = () => {
    setOpen((visible) => !visible);
    if (!open) load();
  };

  const details = (item) => {
    const params = item.params || {};
    // Doctors see who the visit is with; patients see the doctor or provider
    // and, for a family member's visit or order, whose it is.
    if (audience === "doctor") {
      return [
        params.patientName,
        params.scheduledAt ? formatWhen(params.scheduledAt, params.timeZone, language) : "",
      ]
        .filter(Boolean)
        .join(" · ");
    }
    return [
      params.doctorName || params.providerName,
      params.scheduledAt ? formatWhen(params.scheduledAt, params.timeZone, language) : "",
      params.patientName ? `${tx("For")} ${params.patientName}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        aria-expanded={open}
        aria-label={`${tx(open ? "Close notifications" : "Open notifications")}${unread ? ` (${unread} ${tx("unread")})` : ""}`}
        className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-ink transition hover:border-primary/30"
        onClick={toggle}
        type="button"
      >
        <BellIcon />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-rose-600 px-1.5 text-center text-[11px] font-semibold leading-5 text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          className="absolute top-full z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white shadow-xl ltr:right-0 rtl:left-0"
          role="dialog"
          aria-label={tx("Notifications")}
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-ink">{tx("Notifications")}</p>
            {unread > 0 && (
              <button
                className="text-xs font-semibold text-primary hover:underline"
                onClick={() => markRead({ all: true })}
                type="button"
              >
                {tx("Mark all as read")}
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {items === null ? (
              <p className="px-4 py-6 text-center text-sm text-slate-500">
                {tx(failed ? "Could not load notifications." : "Loading...")}
              </p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-slate-500">{tx("No notifications yet.")}</p>
            ) : (
              <ul>
                {items.map((item) => (
                  <li key={item._id}>
                    <button
                      className={`flex w-full gap-3 px-4 py-3 text-start transition hover:bg-slate-50 ${item.read ? "" : "bg-primary-light/40"}`}
                      onClick={() => openItem(item)}
                      type="button"
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 h-2 w-2 flex-none rounded-full ${item.read ? "bg-transparent" : "bg-primary"}`}
                      />
                      <span className="min-w-0">
                        <span className={`block text-sm ${item.read ? "text-slate-600" : "font-semibold text-ink"}`}>
                          {tx(notificationTitle(item))}
                        </span>
                        {details(item) && (
                          <span className="mt-0.5 block text-xs text-slate-500">{details(item)}</span>
                        )}
                        <span className="mt-0.5 block text-[11px] text-slate-400">
                          {formatWhen(item.createdAt, undefined, language)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {hasMore && items?.length > 0 && (
              <button
                className="w-full border-t border-slate-100 px-4 py-2.5 text-sm font-semibold text-primary hover:bg-slate-50 disabled:opacity-50"
                disabled={loading}
                onClick={() => load({ before: items[items.length - 1].createdAt, append: true })}
                type="button"
              >
                {tx(loading ? "Loading..." : "Load more")}
              </button>
            )}
          </div>
          {channels && !channels.sms && !channels.email && (
            <p className="border-t border-slate-100 px-4 py-2.5 text-[11px] text-slate-500">
              {tx("Notifications appear here in the app. SMS and email are not connected yet.")}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
