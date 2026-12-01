// Slutet på "Dev scan logbook" (store/devScanStore): frågeformuläret om hur skanningen gick, med fokus på om de
// röda ringarna satt på rätt cell, och sedan rapporten (services/devScanReport.ts) att kopiera eller skicka som fil.
// Send photos (2026-12-01): uppslagens foton, exakt de bilder rutnätet och ringarna räknats på, i en PDF (sida n =
// uppslag sn i rapporten). Bilderna bäddas in orörda, så att linjesökningen och ringarna kan provas på datorn.
// Done lämnar skanningen; ingenting har sparats.

import { useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, TextInput, Modal, Share, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { Colors } from '../../constants/colors';
import { DEV_QUESTIONS, type DevAnswers } from '../../services/devScanReport';

export function DevScanFinish(p: {
  visible: boolean;
  ringSummary: string;                     // "right 12 · wrong 3 …" från svaren i cellrutan
  buildReport: (answers: DevAnswers) => string;
  onClose: () => void;                     // tillbaka till rapporten
  onDone: () => void;                      // lämna skanningen
  photos?: { uri: string; label: string }[];   // uppslagens foton i rapportens ordning (s1, s2 …)
}) {
  const insets = useSafeAreaInsets();
  const [answers, setAnswers] = useState<DevAnswers>({});
  const [report, setReport] = useState<string | null>(null);
  // Fritextrutan sist i formuläret: rullistan ger plats för tangentbordet och rullar fram rutan när man skriver
  // (2026-12-01: tangentbordet låg över rutan).
  const formRef = useRef<ScrollView>(null);
  const typingNotes = useRef(false);
  const toEnd = () => { setTimeout(() => formRef.current?.scrollToEnd({ animated: true }), 250); };
  const pick = (id: string, opt: string, multi?: boolean) => setAnswers((a) => {
    if (!multi) return { ...a, [id]: a[id] === opt ? '' : opt };
    const cur = Array.isArray(a[id]) ? (a[id] as string[]) : [];
    return { ...a, [id]: cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt] };
  });
  const answered = DEV_QUESTIONS.filter((q) => !q.free && (Array.isArray(answers[q.id]) ? (answers[q.id] as string[]).length : answers[q.id])).length;
  const kb = useMemo(() => (report ? Math.max(1, Math.round(report.length / 1024)) : 0), [report]);

  const share = async () => {
    if (!report) return;
    try { await Share.share({ message: report }); } catch { /* avbrutet */ }
  };
  const [photoBusy, setPhotoBusy] = useState(false);
  const photos = p.photos ?? [];
  const sharePhotos = async () => {
    if (!photos.length || photoBusy) return;
    setPhotoBusy(true);
    try {
      const doc = await PDFDocument.create();
      const font = await doc.embedFont(StandardFonts.Helvetica);
      for (const ph of photos) {
        const b64 = await FileSystem.readAsStringAsync(ph.uri, { encoding: FileSystem.EncodingType.Base64 });
        const img = b64.startsWith('iVBOR') ? await doc.embedPng(b64) : await doc.embedJpg(b64);
        const page = doc.addPage([img.width, img.height]);
        page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
        // Uppslagets namn i hörnet, bara på sidan (bilden i filen är orörd).
        page.drawText(ph.label, { x: 12, y: img.height - 30, size: 20, font, color: rgb(0.9, 0.1, 0.1) });
      }
      doc.setTitle('Blades dev scan photos');
      const uri = `${FileSystem.cacheDirectory}blades-dev-scan-photos-${new Date().toISOString().replace(/[:.]/g, '-')}.pdf`;
      await FileSystem.writeAsStringAsync(uri, await doc.saveAsBase64(), { encoding: FileSystem.EncodingType.Base64 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Dev scan photos' });
      else Alert.alert('Sharing not available', 'Use Copy or send for the report instead.');
    } catch (e: any) {
      Alert.alert("Couldn't make the file", String(e?.message ?? e));
    } finally {
      setPhotoBusy(false);
    }
  };
  const shareFile = async () => {
    if (!report) return;
    try {
      const uri = `${FileSystem.cacheDirectory}blades-dev-scan-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
      await FileSystem.writeAsStringAsync(uri, report);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'text/plain', UTI: 'public.plain-text', dialogTitle: 'Dev scan report' });
      else Alert.alert('Sharing not available', 'Use Copy or send instead.');
    } catch (e: any) {
      Alert.alert("Couldn't make the file", String(e?.message ?? e));
    }
  };

  return (
    <Modal visible={p.visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={p.onClose}>
      <View style={[s.root, { paddingBottom: insets.bottom }]}>
        <View style={s.header}>
          <TouchableOpacity onPress={report ? () => setReport(null) : p.onClose} style={s.headerBtn} accessibilityRole="button">
            <Text style={s.headerBtnText}>{report ? 'Back' : 'Close'}</Text>
          </TouchableOpacity>
          <Text style={s.headerTitle}>{report ? 'Dev scan report' : 'How did the scan go?'}</Text>
          <View style={s.headerBtn} />
        </View>

        {!report ? (
          <ScrollView ref={formRef} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive">
            <View style={s.ringCard}>
              <Text style={s.ringEyebrow}>YOUR ANSWERS ABOUT THE RINGS</Text>
              <Text style={s.ringText}>{p.ringSummary}</Text>
            </View>
            {DEV_QUESTIONS.map((q) => (
              <View key={q.id} style={s.q}>
                <Text style={s.qText}>{q.text}{q.multi ? <Text style={s.qHint}>  (any that fit)</Text> : null}</Text>
                {q.free ? (
                  <TextInput value={String(answers[q.id] ?? '')} onChangeText={(t) => setAnswers((a) => ({ ...a, [q.id]: t }))}
                    style={s.free} multiline placeholder="What worked, what didn't, which rows…" placeholderTextColor={Colors.textMuted}
                    accessibilityLabel={q.text}
                    onFocus={() => { typingNotes.current = true; toEnd(); }} onBlur={() => { typingNotes.current = false; }}
                    onContentSizeChange={() => { if (typingNotes.current) toEnd(); }} />
                ) : (
                  <View style={s.opts}>
                    {q.options!.map((o) => {
                      const on = q.multi ? (Array.isArray(answers[q.id]) && (answers[q.id] as string[]).includes(o)) : answers[q.id] === o;
                      return (
                        <TouchableOpacity key={o} onPress={() => pick(q.id, o, q.multi)} style={[s.opt, on && s.optOn]}
                          accessibilityRole={q.multi ? 'checkbox' : 'radio'} accessibilityState={{ checked: on }}>
                          <Text style={[s.optText, on && s.optTextOn]}>{o}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>
            ))}
            <TouchableOpacity onPress={() => setReport(p.buildReport(answers))} style={s.primary} accessibilityRole="button">
              <Text style={s.primaryText}>Create the report</Text>
            </TouchableOpacity>
            <Text style={s.foot}>{answered} of {DEV_QUESTIONS.filter((q) => !q.free).length} answered. Nothing from this scan is saved.</Text>
          </ScrollView>
        ) : (
          <View style={{ flex: 1 }}>
            <View style={s.actions}>
              <Text style={s.actionsText}>Copy it from the share sheet and paste it to Claude, or send it as a file. About {kb} KB.{photos.length ? ' Send the photos too, so the rings can be tuned on your pages.' : ''}</Text>
              <View style={s.actionRow}>
                <TouchableOpacity onPress={share} style={[s.primary, { flex: 1 }]} accessibilityRole="button">
                  <Ionicons name="copy-outline" size={16} color="#0A1628" />
                  <Text style={s.primaryText}>Copy or send</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={shareFile} style={[s.secondary, { flex: 1 }]} accessibilityRole="button">
                  <Ionicons name="document-text-outline" size={16} color={Colors.textPrimary} />
                  <Text style={s.secondaryText}>Send as file</Text>
                </TouchableOpacity>
              </View>
              {photos.length > 0 && (
                <TouchableOpacity onPress={sharePhotos} disabled={photoBusy} style={[s.secondary, photoBusy && { opacity: 0.5 }]} accessibilityRole="button"
                  accessibilityLabel={`Send the photos of ${photos.length === 1 ? 'the spread' : `the ${photos.length} spreads`} as a PDF`}>
                  <Ionicons name="images-outline" size={16} color={Colors.textPrimary} />
                  <Text style={s.secondaryText}>{photoBusy ? 'Making the file…' : `Send photos (${photos.length})`}</Text>
                </TouchableOpacity>
              )}
            </View>
            <ScrollView style={s.reportBox} contentContainerStyle={{ padding: 12 }}>
              <Text selectable style={s.reportText}>{report.length > 60000 ? `${report.slice(0, 60000)}\n… (the rest is in Copy or send)` : report}</Text>
            </ScrollView>
            <TouchableOpacity onPress={p.onDone} style={[s.done]} accessibilityRole="button">
              <Text style={s.doneText}>Done</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: Colors.border },
  headerBtn: { minWidth: 70, height: 44, justifyContent: 'center', paddingHorizontal: 8 },
  headerBtnText: { color: Colors.primary, fontSize: 16 },
  headerTitle: { flex: 1, textAlign: 'center', color: Colors.textPrimary, fontSize: 17, fontWeight: '800' },
  content: { padding: 16, gap: 18, paddingBottom: 40 },
  ringCard: { padding: 14, borderRadius: 14, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.cardBorder, gap: 4 },
  ringEyebrow: { color: Colors.textMuted, fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  ringText: { color: Colors.textPrimary, fontSize: 14, lineHeight: 20 },
  q: { gap: 8 },
  qText: { color: Colors.textPrimary, fontSize: 15, fontWeight: '700', lineHeight: 21 },
  qHint: { color: Colors.textMuted, fontSize: 12.5, fontWeight: '400' },
  opts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  opt: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: Colors.cardBorder, backgroundColor: 'rgba(255,255,255,0.04)', alignItems: 'center', justifyContent: 'center' },
  optOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  optText: { color: Colors.textPrimary, fontSize: 13.5, fontWeight: '600' },
  optTextOn: { color: '#0A1628', fontWeight: '800' },
  free: { minHeight: 90, borderRadius: 12, borderWidth: 1, borderColor: Colors.cardBorder, backgroundColor: 'rgba(10,22,40,0.6)', color: Colors.textPrimary, fontSize: 14.5, padding: 12, textAlignVertical: 'top' },
  primary: { height: 48, borderRadius: 24, backgroundColor: Colors.primary, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  primaryText: { color: '#0A1628', fontSize: 15, fontWeight: '800' },
  secondary: { height: 48, borderRadius: 24, borderWidth: 1, borderColor: Colors.cardBorder, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  secondaryText: { color: Colors.textPrimary, fontSize: 15, fontWeight: '700' },
  foot: { color: Colors.textMuted, fontSize: 12.5, textAlign: 'center' },
  actions: { padding: 16, gap: 10 },
  actionsText: { color: Colors.textSecondary, fontSize: 13.5, lineHeight: 19 },
  actionRow: { flexDirection: 'row', gap: 10 },
  reportBox: { flex: 1, marginHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: Colors.cardBorder, backgroundColor: '#06101E' },
  reportText: { color: '#CFE0EE', fontSize: 11, lineHeight: 15, fontFamily: 'Menlo' },
  done: { margin: 16, height: 48, borderRadius: 24, borderWidth: 1, borderColor: Colors.cardBorder, alignItems: 'center', justifyContent: 'center' },
  doneText: { color: Colors.textPrimary, fontSize: 15, fontWeight: '800' },
});
