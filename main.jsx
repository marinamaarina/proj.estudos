import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "@supabase/supabase-js";
import {
  BookOpen,
  Calculator,
  CheckCircle2,
  Circle,
  Cloud,
  CloudOff,
  Flame,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import "./style.css";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL?.trim();
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
const ROOM_CODE = (import.meta.env.VITE_ROOM_CODE?.trim() || "EvoluirJuntas30");

const hasSupabaseConfig =
  Boolean(SUPABASE_URL) &&
  Boolean(SUPABASE_ANON_KEY) &&
  !SUPABASE_URL.includes("SEU-PROJETO") &&
  !SUPABASE_ANON_KEY.includes("SUA_CHAVE");

const supabase = hasSupabaseConfig
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const PT_TOPICS = [
  "Interpretação de texto e ideia central",
  "Classes gramaticais e estrutura da palavra",
  "Sintaxe: sujeito, predicado e transitividade",
  "Concordância verbal e nominal",
  "Crase e regência verbal/nominal",
  "Pontuação e coesão textual",
  "Figuras de linguagem e semântica",
  "Produção de parágrafo e argumentação",
  "Revisão gramatical em questões",
  "Simulado rápido e correção de erros",
];

const MATH_TOPICS = [
  "Operações básicas, frações e decimais",
  "Razão, proporção e regra de três",
  "Porcentagem e juros simples",
  "Equações e sistemas do 1º grau",
  "Funções e leitura de gráficos",
  "Geometria plana: áreas e perímetros",
  "Teorema de Pitágoras e ângulos",
  "Estatística: média, moda e mediana",
  "Probabilidade e análise combinatória",
  "Resolução de problemas mistos",
];

const PLAN_30_DAYS = Array.from({ length: 30 }, (_, idx) => {
  const day = idx + 1;
  return {
    day,
    pt: PT_TOPICS[idx % PT_TOPICS.length],
    math: MATH_TOPICS[idx % MATH_TOPICS.length],
  };
});

const STORAGE_KEY = `evoluir-juntas:${ROOM_CODE}:v1`;

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        names: { p1: "Pessoa 1", p2: "Pessoa 2" },
        completed: {},
      };
    }
    const parsed = JSON.parse(raw);
    return {
      names: {
        p1: parsed?.names?.p1 || "Pessoa 1",
        p2: parsed?.names?.p2 || "Pessoa 2",
      },
      completed: parsed?.completed || {},
    };
  } catch {
    return {
      names: { p1: "Pessoa 1", p2: "Pessoa 2" },
      completed: {},
    };
  }
}

function makeTaskKey(profile, day, subject) {
  return `${profile}:${day}:${subject}`;
}

function App() {
  const initialLocal = useMemo(() => loadLocalState(), []);
  const [activeProfile, setActiveProfile] = useState("p1");
  const [names, setNames] = useState(initialLocal.names);
  const [completed, setCompleted] = useState(initialLocal.completed);
  const [selectedDay, setSelectedDay] = useState(1);
  const [syncStatus, setSyncStatus] = useState(
    hasSupabaseConfig ? "Conectando..." : "Modo demonstração (local)"
  );
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ names, completed }));
    } catch {
      // Ignora erro de armazenamento privado
    }
  }, [names, completed]);

  useEffect(() => {
    if (!supabase) return;

    let isMounted = true;

    async function fetchProgress() {
      setSyncStatus("Sincronizando...");
      const { data, error } = await supabase
        .from("study_progress")
        .select("profile, day, subject, completed")
        .eq("room_code", ROOM_CODE);

      if (!isMounted) return;

      if (error) {
        setSyncStatus("Erro na nuvem (usando local)");
        setErrorMsg(error.message);
        return;
      }

      setErrorMsg("");
      const nextMap = {};
      for (const row of data || []) {
        nextMap[makeTaskKey(row.profile, row.day, row.subject)] = Boolean(
          row.completed
        );
      }
      setCompleted(nextMap);
      setSyncStatus(`Sincronizado (${ROOM_CODE})`);
    }

    fetchProgress();

    const channel = supabase
      .channel(`room-${ROOM_CODE}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "study_progress",
          filter: `room_code=eq.${ROOM_CODE}`,
        },
        (payload) => {
          const row = payload.new || payload.old;
          if (!row) return;
          setCompleted((prev) => {
            const key = makeTaskKey(row.profile, row.day, row.subject);
            if (payload.eventType === "DELETE") {
              const copy = { ...prev };
              delete copy[key];
              return copy;
            }
            return { ...prev, [key]: Boolean(row.completed) };
          });
          setSyncStatus(`Sincronizado (${ROOM_CODE})`);
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, []);

  async function toggleTask(day, subject) {
    const key = makeTaskKey(activeProfile, day, subject);
    const nextValue = !Boolean(completed[key]);

    setCompleted((prev) => ({ ...prev, [key]: nextValue }));
    setErrorMsg("");

    if (!supabase) return;

    const { error } = await supabase.from("study_progress").upsert(
      {
        room_code: ROOM_CODE,
        profile: activeProfile,
        day,
        subject,
        completed: nextValue,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "room_code,profile,day,subject" }
    );

    if (error) {
      setErrorMsg(`Falha ao salvar na nuvem: ${error.message}`);
    }
  }

  const totalTasksPerPerson = 60; // 30 dias x 2 matérias

  const stats = useMemo(() => {
    function getProfileStats(profile) {
      let done = 0;
      let ptDone = 0;
      let mathDone = 0;
      let completedDays = 0;

      for (let d = 1; d <= 30; d += 1) {
        const pt = Boolean(completed[makeTaskKey(profile, d, "pt")]);
        const math = Boolean(completed[makeTaskKey(profile, d, "math")]);
        if (pt) {
          done += 1;
          ptDone += 1;
        }
        if (math) {
          done += 1;
          mathDone += 1;
        }
        if (pt && math) completedDays += 1;
      }

      return {
        done,
        ptDone,
        mathDone,
        completedDays,
        pct: Math.round((done / totalTasksPerPerson) * 100),
      };
    }

    const p1 = getProfileStats("p1");
    const p2 = getProfileStats("p2");
    const combinedDone = p1.done + p2.done;
    const combinedTotal = totalTasksPerPerson * 2;

    return {
      p1,
      p2,
      combinedPct: Math.round((combinedDone / combinedTotal) * 100),
      combinedDone,
      combinedTotal,
    };
  }, [completed]);

  const achievements = useMemo(() => {
    const current = activeProfile === "p1" ? stats.p1 : stats.p2;
    return [
      {
        id: "first-step",
        title: "Primeiro Passo",
        desc: "Conclua 1 tarefa no plano",
        unlocked: current.done >= 1,
      },
      {
        id: "full-day",
        title: "Dia Completo",
        desc: "Finalize Português e Matemática no mesmo dia",
        unlocked: current.completedDays >= 1,
      },
      {
        id: "streak-5",
        title: "Ritmo Constante",
        desc: "Complete 5 dias inteiros (PT + Mat)",
        unlocked: current.completedDays >= 5,
      },
      {
        id: "halfway",
        title: "Metade do Caminho",
        desc: "Alcance 50% do plano individual",
        unlocked: current.pct >= 50,
      },
    ];
  }, [activeProfile, stats]);

  const currentDayPlan = PLAN_30_DAYS[selectedDay - 1];
  const currentPtDone = Boolean(
    completed[makeTaskKey(activeProfile, selectedDay, "pt")]
  );
  const currentMathDone = Boolean(
    completed[makeTaskKey(activeProfile, selectedDay, "math")]
  );

  return (
    <div className="app-shell">
      <header className="hero">
        <div>
          <span className="badge">
            <Sparkles size={14} /> Plano de 30 Dias • Português & Matemática
          </span>
          <h1>Projeto Evoluir Juntas</h1>
          <p className="subtitle">
            Acompanhem o ritmo diário, marquem as tarefas e evoluam juntas.
          </p>
        </div>

        <div className="sync-pill">
          {hasSupabaseConfig ? <Cloud size={16} /> : <CloudOff size={16} />}
          <span>{syncStatus}</span>
        </div>
      </header>

      {errorMsg && <div className="alert-error">{errorMsg}</div>}

      <section className="profiles-bar" aria-label="Perfis">
        <button
          type="button"
          className={`profile-tab ${activeProfile === "p1" ? "active" : ""}`}
          onClick={() => setActiveProfile("p1")}
        >
          <Users size={16} />
          <span>{names.p1}</span>
          <strong>{stats.p1.pct}%</strong>
        </button>

        <button
          type="button"
          className={`profile-tab ${activeProfile === "p2" ? "active" : ""}`}
          onClick={() => setActiveProfile("p2")}
        >
          <Users size={16} />
          <span>{names.p2}</span>
          <strong>{stats.p2.pct}%</strong>
        </button>

        <div className="name-editors">
          <label>
            Nome 1
            <input
              type="text"
              maxLength={24}
              value={names.p1}
              onChange={(e) =>
                setNames((prev) => ({
                  ...prev,
                  p1: e.target.value || "Pessoa 1",
                }))
              }
            />
          </label>
          <label>
            Nome 2
            <input
              type="text"
              maxLength={24}
              value={names.p2}
              onChange={(e) =>
                setNames((prev) => ({
                  ...prev,
                  p2: e.target.value || "Pessoa 2",
                }))
              }
            />
          </label>
        </div>
      </section>

      <section className="stats-grid">
        <article className="card">
          <div className="card-head">
            <span>Progresso das Duas</span>
            <Flame size={18} />
          </div>
          <div className="big-metric">{stats.combinedPct}%</div>
          <p className="muted">
            {stats.combinedDone} de {stats.combinedTotal} tarefas concluídas
          </p>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${stats.combinedPct}%` }}
            />
          </div>
        </article>

        <article className="card">
          <div className="card-head">
            <span>{names.p1}</span>
            <span>{stats.p1.pct}%</span>
          </div>
          <p className="muted">
            PT: {stats.p1.ptDone}/30 • Mat: {stats.p1.mathDone}/30
          </p>
          <div className="progress-track">
            <div
              className="progress-fill alt"
              style={{ width: `${stats.p1.pct}%` }}
            />
          </div>
        </article>

        <article className="card">
          <div className="card-head">
            <span>{names.p2}</span>
            <span>{stats.p2.pct}%</span>
          </div>
          <p className="muted">
            PT: {stats.p2.ptDone}/30 • Mat: {stats.p2.mathDone}/30
          </p>
          <div className="progress-track">
            <div
              className="progress-fill warm"
              style={{ width: `${stats.p2.pct}%` }}
            />
          </div>
        </article>
      </section>

      <main className="main-grid">
        <section className="card">
          <h2>Cronograma de 30 Dias</h2>
          <p className="muted">
            Selecione um dia para ver e marcar as tarefas de{" "}
            <strong>{activeProfile === "p1" ? names.p1 : names.p2}</strong>.
          </p>

          <div className="days-grid">
            {PLAN_30_DAYS.map((item) => {
              const pt = Boolean(
                completed[makeTaskKey(activeProfile, item.day, "pt")]
              );
              const math = Boolean(
                completed[makeTaskKey(activeProfile, item.day, "math")]
              );
              const statusClass =
                pt && math ? "done-full" : pt || math ? "done-partial" : "";

              return (
                <button
                  key={item.day}
                  type="button"
                  onClick={() => setSelectedDay(item.day)}
                  className={`day-btn ${statusClass} ${
                    selectedDay === item.day ? "selected" : ""
                  }`}
                >
                  Dia {item.day}
                </button>
              );
            })}
          </div>

          <div className="day-detail">
            <h3>Dia {currentDayPlan.day}</h3>

            <button
              type="button"
              className={`task-item ${currentPtDone ? "completed" : ""}`}
              onClick={() => toggleTask(selectedDay, "pt")}
            >
              <div className="task-left">
                {currentPtDone ? (
                  <CheckCircle2 size={20} />
                ) : (
                  <Circle size={20} />
                )}
                <div>
                  <span className="task-subject">
                    <BookOpen size={14} /> Português
                  </span>
                  <strong>{currentDayPlan.pt}</strong>
                </div>
              </div>
              <span className="task-tag">
                {currentPtDone ? "Concluído" : "Marcar"}
              </span>
            </button>

            <button
              type="button"
              className={`task-item ${currentMathDone ? "completed" : ""}`}
              onClick={() => toggleTask(selectedDay, "math")}
            >
              <div className="task-left">
                {currentMathDone ? (
                  <CheckCircle2 size={20} />
                ) : (
                  <Circle size={20} />
                )}
                <div>
                  <span className="task-subject">
                    <Calculator size={14} /> Matemática
                  </span>
                  <strong>{currentDayPlan.math}</strong>
                </div>
              </div>
              <span className="task-tag">
                {currentMathDone ? "Concluído" : "Marcar"}
              </span>
            </button>
          </div>
        </section>

        <aside className="card">
          <h2>
            <Trophy size={18} /> Conquistas
          </h2>
          <p className="muted">
            Progresso de conquistas para{" "}
            <strong>{activeProfile === "p1" ? names.p1 : names.p2}</strong>.
          </p>

          <ul className="achievements-list">
            {achievements.map((ach) => (
              <li
                key={ach.id}
                className={`achievement-item ${ach.unlocked ? "unlocked" : ""}`}
              >
                <div>
                  <strong>{ach.title}</strong>
                  <p>{ach.desc}</p>
                </div>
                <span className="ach-badge">
                  {ach.unlocked ? "Desbloqueada" : "Bloqueada"}
                </span>
              </li>
            ))}
          </ul>
        </aside>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
