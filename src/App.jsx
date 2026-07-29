import { useCallback, useEffect, useState } from "react";
import "./App.css";

const RECENT_STOPS_KEY = "bus-arrival-recent-stops";
const REFRESH_INTERVAL_MS = 30_000;

function loadRecentStops() {
  try {
    const raw = localStorage.getItem(RECENT_STOPS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveRecentStop(id, recentStops) {
  const next = [id, ...recentStops.filter((stop) => stop !== id)].slice(0, 5);
  localStorage.setItem(RECENT_STOPS_KEY, JSON.stringify(next));
  return next;
}

async function fetchBusArrival(id, signal) {
  const response = await fetch(`https://sg-bus-arrivals.vercel.app/?id=${id}`, { signal });
  if (!response.ok) {
    throw new Error("Bus stop not found. Double-check the ID and try again.");
  }
  const data = await response.json();
  if (!data || !Array.isArray(data.services)) {
    throw new Error("Bus stop not found. Double-check the ID and try again.");
  }
  return data;
}

function arrivalStatus(mins) {
  if (mins < 0) return { label: "Arrived", tone: "arrived" };
  if (mins === 0) return { label: "Due", tone: "urgent" };
  if (mins <= 3) return { label: `${mins} min`, tone: "urgent" };
  if (mins <= 8) return { label: `${mins} min`, tone: "warn" };
  return { label: `${mins} min`, tone: "good" };
}

function BusCard({ service }) {
  const status = arrivalStatus(service.next_bus_mins);
  return (
    <li className="bus-card">
      <div className="bus-card__number" aria-hidden="true">
        {service.bus_no}
      </div>
      <div className="bus-card__info">
        <span className="bus-card__label">Bus {service.bus_no}</span>
        {service.operator && <span className="bus-card__operator">{service.operator}</span>}
      </div>
      <span className={`bus-card__badge bus-card__badge--${status.tone}`}>
        {status.tone === "urgent" && <span className="pulse-dot" />}
        {status.label}
      </span>
    </li>
  );
}

function SearchBar({ value, onChange, onSubmit, disabled }) {
  return (
    <form className="search-bar" onSubmit={onSubmit}>
      <svg className="search-bar__icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path
          fill="currentColor"
          d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14"
        />
      </svg>
      <input
        type="text"
        inputMode="numeric"
        value={value}
        onChange={onChange}
        placeholder="Enter bus stop ID, e.g. 83139"
        aria-label="Bus stop ID"
      />
      <button type="submit" disabled={disabled || !value.trim()}>
        Search
      </button>
    </form>
  );
}

export default function App() {
  const [inputValue, setInputValue] = useState("");
  const [busStopId, setBusStopId] = useState("");
  const [busArrivalData, setBusArrivalData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [recentStops, setRecentStops] = useState(loadRecentStops);

  const load = useCallback((id, { silent } = {}) => {
    if (!id) return;
    const controller = new AbortController();
    if (!silent) setLoading(true);
    setError(null);
    fetchBusArrival(id, controller.signal)
      .then((data) => {
        setBusArrivalData(data);
        setLastUpdated(new Date());
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setError(err.message || "Something went wrong. Please try again.");
          setBusArrivalData(null);
        }
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!busStopId) return;
    const cancel = load(busStopId);
    return cancel;
  }, [busStopId, load]);

  useEffect(() => {
    if (!busStopId) return;
    const interval = setInterval(() => load(busStopId, { silent: true }), REFRESH_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [busStopId, load]);

  const submitStop = useCallback(
    (id) => {
      const trimmed = id.trim();
      if (!trimmed) return;
      setInputValue(trimmed);
      setBusStopId(trimmed);
      setRecentStops((prev) => saveRecentStop(trimmed, prev));
    },
    []
  );

  function handleSubmit(event) {
    event.preventDefault();
    submitStop(inputValue);
  }

  const secondsAgoLabel = useRelativeTime(lastUpdated);

  return (
    <div className="page">
      <header className="hero">
        <span className="hero__badge">🚌 Live SG Bus Arrivals</span>
        <h1>Bus Arrival</h1>
        <p>Enter a bus stop ID to see how many minutes until your next ride.</p>

        <SearchBar
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onSubmit={handleSubmit}
          disabled={loading}
        />

        {recentStops.length > 0 && (
          <div className="recent-stops">
            <span className="recent-stops__label">Recent:</span>
            {recentStops.map((stop) => (
              <button
                key={stop}
                type="button"
                className={`recent-stops__chip ${stop === busStopId ? "is-active" : ""}`}
                onClick={() => submitStop(stop)}
              >
                {stop}
              </button>
            ))}
          </div>
        )}
      </header>

      <main className="content">
        {loading && !busArrivalData && (
          <div className="state-panel">
            <span className="spinner" aria-hidden="true" />
            <p>Fetching arrival times&hellip;</p>
          </div>
        )}

        {error && (
          <div className="state-panel state-panel--error">
            <span aria-hidden="true">⚠️</span>
            <p>{error}</p>
          </div>
        )}

        {!loading && !error && !busArrivalData && (
          <div className="state-panel state-panel--empty">
            <span aria-hidden="true">🚏</span>
            <p>Search for a bus stop to get started.</p>
          </div>
        )}

        {busArrivalData && (
          <section className="results" aria-live="polite">
            <div className="results__header">
              <h2>Bus Stop {busArrivalData.bus_stop_id}</h2>
              <div className="results__meta">
                {lastUpdated && <span>Updated {secondsAgoLabel}</span>}
                <button
                  type="button"
                  className="refresh-button"
                  onClick={() => load(busStopId)}
                  disabled={loading}
                  aria-label="Refresh arrival times"
                >
                  <svg
                    className={loading ? "is-spinning" : ""}
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    aria-hidden="true"
                  >
                    <path
                      fill="currentColor"
                      d="M17.65 6.35A7.95 7.95 0 0 0 12 4a8 8 0 1 0 7.75 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4z"
                    />
                  </svg>
                </button>
              </div>
            </div>

            {busArrivalData.services.length === 0 ? (
              <div className="state-panel state-panel--empty">
                <span aria-hidden="true">😴</span>
                <p>No buses currently servicing this stop.</p>
              </div>
            ) : (
              <ul className="bus-list">
                {busArrivalData.services.map((service) => (
                  <BusCard key={service.bus_no} service={service} />
                ))}
              </ul>
            )}
          </section>
        )}
      </main>

      <footer className="footer">
        <p>Data refreshes automatically every 30 seconds.</p>
      </footer>
    </div>
  );
}

function useRelativeTime(date) {
  const [, forceTick] = useState(0);

  useEffect(() => {
    if (!date) return;
    const interval = setInterval(() => forceTick((n) => n + 1), 1000);
    return () => clearInterval(interval);
  }, [date]);

  if (!date) return "";
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  return `${minutes}m ago`;
}
