import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useState } from 'react';
import { Share, View } from 'react-native';
import { formatInviteCode, inviteShareMessage } from '../utils/format';
import { success } from '../utils/haptics';
import { Button } from './ui';

/** Botones de Copiar y Compartir para el código de pareja. */
export function CodeActions({ code }: { code: string | null }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    if (!code) return;
    await Clipboard.setStringAsync(formatInviteCode(code));
    success();
    setCopied(true);
  };

  const share = async () => {
    if (!code) return;
    await Share.share({ message: inviteShareMessage(code) });
  };

  return (
    <View className="flex-row">
      <Button
        title={copied ? '¡Copiado!' : 'Copiar'}
        icon={copied ? 'checkmark' : 'copy-outline'}
        variant="outline"
        size="sm"
        onPress={copy}
        disabled={!code}
        className="mr-2 flex-1"
      />
      <Button
        title="Compartir"
        icon="share-social-outline"
        variant="outline"
        size="sm"
        onPress={share}
        disabled={!code}
        className="flex-1"
      />
    </View>
  );
}
