import React, { useEffect, useRef, useState } from 'react';
import { Play, RotateCcw, Trophy } from 'lucide-react';
import { soundEngine } from '../../utils/soundEngine';

export const GamesView: React.FC = () => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [highScore, setHighScore] = useState<number>(() => {
    const saved = localStorage.getItem('omnitrix_high_score');
    return saved ? Number(saved) || 0 : 0;
  });
  const [lives, setLives] = useState(3);
  const [feedback, setFeedback] = useState<string>('Align the orbiting pulse with the target zone.');

  const [cursorDeg, setCursorDeg] = useState(0);
  const [targetDeg, setTargetDeg] = useState(90);
  const [speedDegPerSec, setSpeedDegPerSec] = useState(145);

  const cursorRef = useRef(0);
  const animRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isPlaying) return;
    let last = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      cursorRef.current = (cursorRef.current + speedDegPerSec * dt) % 360;
      setCursorDeg(cursorRef.current);
      animRef.current = requestAnimationFrame(loop);
    };
    animRef.current = requestAnimationFrame(loop);
    return () => {
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
    };
  }, [isPlaying, speedDegPerSec]);

  const startGame = () => {
    soundEngine.playSelect();
    setScore(0);
    setStreak(0);
    setLives(3);
    setSpeedDegPerSec(150);
    setTargetDeg(Math.floor(Math.random() * 360));
    cursorRef.current = 0;
    setCursorDeg(0);
    setFeedback('Tap LOCK PULSE when the cobalt beam crosses the acid-lime arc.');
    setIsPlaying(true);
  };

  const lockPulse = () => {
    if (!isPlaying) return;
    const rawDiff = Math.abs(cursorRef.current - targetDeg);
    const diff = Math.min(rawDiff, 360 - rawDiff);

    if (diff <= 24) {
      soundEngine.playSelect();
      const nextStreak = streak + 1;
      const points = diff <= 10 ? 150 : 100;
      const gained = points + nextStreak * 20;
      const nextScore = score + gained;
      setScore(nextScore);
      setStreak(nextStreak);
      if (nextScore > highScore) {
        setHighScore(nextScore);
        localStorage.setItem('omnitrix_high_score', String(nextScore));
      }
      setSpeedDegPerSec((s) => Math.min(340, s + 14));
      setTargetDeg((targetDeg + 95 + Math.floor(Math.random() * 170)) % 360);
      setFeedback(diff <= 10 ? `Perfect Core Lock! +${gained} pts` : `Good Lock! +${gained} pts`);
    } else {
      soundEngine.playTick();
      const nextLives = lives - 1;
      setLives(nextLives);
      setStreak(0);
      if (nextLives <= 0) {
        setIsPlaying(false);
        setFeedback(`Core overload. Final score: ${score} pts.`);
      } else {
        setFeedback(`Missed target (${Math.round(diff)}° off). ${nextLives} shields left.`);
      }
    }
  };

  const radCursor = ((cursorDeg - 90) * Math.PI) / 180;
  const radTarget = ((targetDeg - 90) * Math.PI) / 180;
  const r = 104;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
      {/* Left: Radial Reflex Game Arena */}
      <div className="lg:col-span-7 rounded-2xl border border-[#006BFF]/35 bg-[#050A14]/90 p-6 flex flex-col items-center">
        <div className="w-full flex items-center justify-between text-xs mb-3">
          <span className="font-display tracking-wider text-white">OMNITRIX CORE LOCK</span>
          <span className="font-mono-tech text-[#B7FF00]">
            Shields: {'● '.repeat(lives).trim() || '0'}
          </span>
        </div>

        <div className="relative w-64 h-64 sm:w-72 sm:h-72 flex items-center justify-center">
          <svg viewBox="0 0 260 260" className="w-full h-full" aria-hidden="true">
            <circle cx="130" cy="130" r={r} fill="none" stroke="rgba(0,107,255,0.28)" strokeWidth="14" />
            {/* Target arc */}
            <circle
              cx="130"
              cy="130"
              r={r}
              fill="none"
              stroke="#B7FF00"
              strokeWidth="14"
              strokeLinecap="round"
              strokeDasharray="62 600"
              transform={`rotate(${targetDeg - 90 - 17} 130 130)`}
            />
            {/* Target center marker */}
            <circle
              cx={130 + Math.cos(radTarget) * r}
              cy={130 + Math.sin(radTarget) * r}
              r="5"
              fill="#030407"
            />
            {/* Sweeping pulse orb */}
            <circle
              cx={130 + Math.cos(radCursor) * r}
              cy={130 + Math.sin(radCursor) * r}
              r="11"
              fill="#006BFF"
              stroke="#FFFFFF"
              strokeWidth="2.5"
            />
          </svg>

          <button
            type="button"
            onClick={isPlaying ? lockPulse : startGame}
            className="absolute w-28 h-28 rounded-full bg-[#081224] border-2 border-[#B7FF00]/80 shadow-[0_0_28px_rgba(183,255,0,0.38)] flex flex-col items-center justify-center text-center hover:scale-105 active:scale-95 transition-transform cursor-pointer"
          >
            {isPlaying ? (
              <>
                <span className="font-display text-xs font-bold text-[#B7FF00] tracking-wider">
                  LOCK
                </span>
                <span className="text-[10px] text-[#9FB3CE] mt-0.5">PULSE</span>
              </>
            ) : (
              <>
                <Play className="w-6 h-6 text-[#B7FF00] mb-1" />
                <span className="font-display text-[11px] font-bold text-white tracking-wider">
                  START
                </span>
              </>
            )}
          </button>
        </div>

        <p className="mt-3 text-xs text-center text-[#D7E4F8] min-h-[1.5rem]">{feedback}</p>
      </div>

      {/* Right: Scoreboard & Controls */}
      <div className="lg:col-span-5 rounded-2xl border border-[#006BFF]/35 bg-[#060C18]/85 p-5 flex flex-col justify-between gap-4">
        <div>
          <h3 className="font-display text-sm font-semibold text-white tracking-wider">
            TELEMETRY SCOREBOARD
          </h3>
          <p className="text-xs text-[#9FB3CE] mt-1">
            Test your reaction precision against accelerating Omnitrix orbital pulses.
          </p>

          <div className="grid grid-cols-2 gap-3 mt-5">
            <div className="p-3.5 rounded-xl bg-[#091224] border border-[#006BFF]/25">
              <span className="block text-[11px] text-[#9FB3CE]">Current Score</span>
              <span className="font-mono-tech text-2xl font-bold text-white mt-1 block">
                {score}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-[#091224] border border-[#006BFF]/25">
              <span className="block text-[11px] text-[#9FB3CE]">Combo Streak</span>
              <span className="font-mono-tech text-2xl font-bold text-[#B7FF00] mt-1 block">
                {streak}x
              </span>
            </div>
            <div className="col-span-2 p-3.5 rounded-xl bg-[#091224] border border-[#B7FF00]/30 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#B7FF00]" />
                <span className="text-xs text-[#D7E4F8]">Best Record</span>
              </div>
              <span className="font-mono-tech text-lg font-bold text-white">{highScore}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={startGame}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full border border-[#006BFF]/50 text-xs font-display tracking-wider uppercase text-white hover:border-[#B7FF00] transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restart Trial
        </button>
      </div>
    </div>
  );
};
