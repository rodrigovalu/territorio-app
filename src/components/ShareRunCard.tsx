/**
 * Cartão para compartilhar a corrida (formato Stories do Instagram, 9:16).
 *
 * Como funciona: o mapa do percurso é desenhado num MapView do tamanho exato do cartão;
 * quando ele termina de carregar, tiramos uma "foto" dele (takeSnapshot) e trocamos o mapa
 * pela imagem. Só então o cartão inteiro é capturado (react-native-view-shot), porque o mapa
 * nativo não aparece em capturas de tela de views. Se a foto do mapa falhar, o percurso é
 * desenhado em vetor sobre fundo escuro.
 */
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Polyline as SvgPolyline } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';

import { fmtDuration, fmtKm, fmtPaceS } from '@/lib/format';
import { colors, mapStyleDark } from '@/theme';

import { Button } from './ui';

type Coord = { latitude: number; longitude: number };

export type ShareRunData = {
  distanceKm: number;
  movingSeconds: number;
  avgPaceS: number | null;
  elevationGainM: number;
  startedAt: string;
  coords: Coord[];
};

const CARD_W = 300;
const CARD_H = (CARD_W * 16) / 9; // 533
const MAP_H = Math.round(CARD_H * 0.56);
const LOGO = require('@/assets/images/logo-pacehunter.png');

function fmtShareDate(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
}

/** Percurso em vetor (usado se a foto do mapa não sair) */
function RouteSvg({ coords, w, h }: { coords: Coord[]; w: number; h: number }) {
  const pts = useMemo(() => {
    if (coords.length < 2) return '';
    const lats = coords.map((c) => c.latitude);
    const lngs = coords.map((c) => c.longitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const k = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180));
    const spanX = Math.max((maxLng - minLng) * k, 1e-6);
    const spanY = Math.max(maxLat - minLat, 1e-6);
    const pad = 28;
    const scale = Math.min((w - 2 * pad) / spanX, (h - 2 * pad) / spanY);
    const ox = (w - spanX * scale) / 2;
    const oy = (h - spanY * scale) / 2;
    return coords
      .map((c) => `${(ox + (c.longitude - minLng) * k * scale).toFixed(1)},${(oy + (maxLat - c.latitude) * scale).toFixed(1)}`)
      .join(' ');
  }, [coords, w, h]);
  const first = pts.split(' ')[0]?.split(',').map(Number);
  const last = pts.split(' ').pop()?.split(',').map(Number);
  return (
    <Svg width={w} height={h}>
      <SvgPolyline points={pts} fill="none" stroke={colors.accent} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" />
      {first && <Circle cx={first[0]} cy={first[1]} r={5} fill="#22C55E" stroke="#fff" strokeWidth={1.5} />}
      {last && <Circle cx={last[0]} cy={last[1]} r={5} fill={colors.danger} stroke="#fff" strokeWidth={1.5} />}
    </Svg>
  );
}

export function ShareRunCard({ data, visible, onClose }: { data: ShareRunData; visible: boolean; onClose: () => void }) {
  const cardRef = useRef<ComponentRef<typeof View>>(null);
  const mapRef = useRef<MapView>(null);
  const [mapUri, setMapUri] = useState<string | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [sharing, setSharing] = useState(false);
  const hasRoute = data.coords.length > 1;
  const ready = !hasRoute || !!mapUri || mapFailed;

  async function snapshotMap() {
    try {
      mapRef.current?.fitToCoordinates(data.coords, {
        edgePadding: { top: 40, bottom: 40, left: 30, right: 30 },
        animated: false,
      });
      // espera os blocos do mapa carregarem na nova posição
      await new Promise((r) => setTimeout(r, 1200));
      const uri = await mapRef.current?.takeSnapshot({ format: 'png', result: 'file' });
      if (uri) setMapUri(uri);
      else setMapFailed(true);
    } catch {
      setMapFailed(true);
    }
  }

  async function share() {
    setSharing(true);
    try {
      const uri = await captureRef(cardRef, { format: 'png', quality: 1, width: 1080, height: 1920, result: 'tmpfile' });
      if (!(await Sharing.isAvailableAsync())) throw new Error('Compartilhamento indisponível neste aparelho.');
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Compartilhar corrida' });
    } catch (e) {
      Alert.alert('Não foi possível compartilhar', (e as Error).message);
    } finally {
      setSharing(false);
    }
  }

  const km = fmtKm(data.distanceKm, 2);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.screen}>
        <View style={s.header}>
          <Text style={s.headerTitle}>Compartilhar corrida</Text>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
            <Text style={s.close}>Fechar</Text>
          </Pressable>
        </View>

        <View style={s.center}>
          {/* ======= o cartão (é isto que vira a imagem) ======= */}
          <View ref={cardRef} collapsable={false} style={s.card}>
            <View style={{ height: MAP_H, backgroundColor: '#1D2329' }}>
              {hasRoute && !mapUri && !mapFailed && (
                <MapView
                  ref={mapRef}
                  style={StyleSheet.absoluteFill}
                  provider={PROVIDER_GOOGLE}
                  customMapStyle={mapStyleDark}
                  toolbarEnabled={false}
                  scrollEnabled={false}
                  zoomEnabled={false}
                  rotateEnabled={false}
                  pitchEnabled={false}
                  initialRegion={{ ...data.coords[0], latitudeDelta: 0.02, longitudeDelta: 0.02 }}
                  onMapLoaded={snapshotMap}>
                  <Polyline coordinates={data.coords} strokeColor={colors.accent} strokeWidth={6} />
                </MapView>
              )}
              {mapUri && <Image source={{ uri: mapUri }} style={StyleSheet.absoluteFill} contentFit="cover" />}
              {(mapFailed || !hasRoute) && (
                <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
                  {hasRoute ? <RouteSvg coords={data.coords} w={CARD_W} h={MAP_H} /> : null}
                </View>
              )}
              <LinearGradient
                colors={['rgba(14,17,22,0.85)', 'rgba(14,17,22,0)']}
                style={[StyleSheet.absoluteFill, { height: 90 }]}
              />
              <LinearGradient
                colors={['rgba(14,17,22,0)', colors.bg]}
                style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 70 }}
              />
              <Image source={LOGO} style={s.logo} contentFit="contain" />
            </View>

            <View style={s.stats}>
              <Text style={s.date}>{fmtShareDate(data.startedAt)}</Text>
              <Text style={s.km}>
                {km}
                <Text style={s.kmUnit}> km</Text>
              </Text>
              <View style={s.row}>
                <View style={s.cell}>
                  <Text style={s.value}>{fmtPaceS(data.avgPaceS)}</Text>
                  <Text style={s.label}>pace /km</Text>
                </View>
                <View style={s.sep} />
                <View style={s.cell}>
                  <Text style={s.value}>{fmtDuration(data.movingSeconds)}</Text>
                  <Text style={s.label}>tempo</Text>
                </View>
                {data.elevationGainM > 0 && (
                  <>
                    <View style={s.sep} />
                    <View style={s.cell}>
                      <Text style={s.value}>{data.elevationGainM} m</Text>
                      <Text style={s.label}>subida</Text>
                    </View>
                  </>
                )}
              </View>
              <View style={s.footer}>
                <Text style={s.footerText}>Corra e conquiste territórios com o</Text>
                <Text style={s.footerBrand}>
                  PACE <Text style={{ color: colors.accent }}>HUNTER</Text>
                </Text>
              </View>
            </View>
          </View>
          {/* ================================================ */}
        </View>

        <View style={{ padding: 16, gap: 8 }}>
          {!ready ? (
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, padding: 14 }}>
              <ActivityIndicator color={colors.accent} />
              <Text style={{ color: colors.mute }}>Preparando o mapa…</Text>
            </View>
          ) : (
            <Button title="Compartilhar (Instagram, WhatsApp…)" onPress={share} loading={sharing} />
          )}
          <Text style={{ color: colors.mute, fontSize: 12, textAlign: 'center' }}>
            A imagem sai no tamanho dos Stories (1080 × 1920). Para salvar no celular, escolha “Salvar” ou “Fotos”.
          </Text>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#05070A' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  headerTitle: { color: colors.ink, fontSize: 18, fontWeight: '800' },
  close: { color: colors.accent, fontSize: 16, fontWeight: '700' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: { width: CARD_W, height: CARD_H, backgroundColor: colors.bg, borderRadius: 18, overflow: 'hidden' },
  logo: { position: 'absolute', top: 12, left: 14, width: 140, height: 140 * (547 / 1420) },
  stats: { flex: 1, paddingHorizontal: 20, paddingBottom: 14, justifyContent: 'space-between' },
  date: { color: colors.mute, fontSize: 12 },
  km: { color: colors.ink, fontSize: 58, fontWeight: '900', fontStyle: 'italic', lineHeight: 64, fontVariant: ['tabular-nums'] },
  kmUnit: { fontSize: 22, color: colors.accent, fontStyle: 'italic' },
  row: { flexDirection: 'row', alignItems: 'center' },
  cell: { flex: 1 },
  sep: { width: 1, height: 30, backgroundColor: colors.line, marginHorizontal: 10 },
  value: { color: colors.ink, fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  label: { color: colors.mute, fontSize: 11, marginTop: 1 },
  footer: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8 },
  footerText: { color: colors.mute, fontSize: 11, textAlign: 'center' },
  footerBrand: { color: colors.ink, fontSize: 15, fontWeight: '900', fontStyle: 'italic', textAlign: 'center', letterSpacing: 0.5 },
});
