import React, { useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface VoiceInputButtonProps {
  onTranscript: (text: string) => void;
}

export const VoiceInputButton: React.FC<VoiceInputButtonProps> = ({ onTranscript }) => {
  const { t, language } = useAuth();
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startVoice = () => {
    setError(null);
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('Voice recognition requires Chrome, Edge, or Safari.');
      return;
    }

    const rec = new SpeechRec();
    rec.lang = language === 'te' ? 'te-IN' : language === 'hi' ? 'hi-IN' : 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    setListening(true);
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) onTranscript(transcript);
      setListening(false);
    };
    rec.onerror = () => {
      setError('Could not capture audio. Check microphone permissions.');
      setListening(false);
    };
    rec.onend = () => setListening(false);
    rec.start();
  };

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={startVoice}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
          listening
            ? 'bg-rose-600 text-white animate-pulse'
            : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-300'
        }`}
      >
        {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
        {listening ? t('listening') : t('voiceAssist')}
      </button>
      {error && <span className="text-[11px] text-amber-600 dark:text-amber-400">{error}</span>}
    </div>
  );
};
