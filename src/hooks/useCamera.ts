import { useIsFocused } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { type CameraView, lookCamera } from '../services/camera';

/** Estado de la cámara, solo con la pantalla a la vista. null: todavía no se sabe */
export function useCamera(every: number): { view: CameraView | null; watching: boolean; look: () => void } {
  const focused = useIsFocused();
  const [active, setActive] = useState(AppState.currentState !== 'background');
  const [view, setView] = useState<CameraView | null>(null);
  const [round, setRound] = useState(0);
  const watching = focused && active;

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s !== 'background'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!watching) return undefined;
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      const next = await lookCamera();
      if (over) return;
      setView(next);
      timer = setTimeout(() => void look(), every);
    };
    void look();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [watching, every, round]);

  return { view, watching, look: () => setRound((r) => r + 1) };
}
