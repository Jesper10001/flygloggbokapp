// Settings-byggstenarna (rubriker, kort, rader) som delas av pilotens och crew-lägets Settings, så att de ser
// exakt likadana ut. Flyttade hit ur app/(tabs)/settings.tsx 2026-11-26 utan ändringar.
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../../constants/colors';
import { TourPress } from '../TourPress';

export function SectionHeader({ children }: { children: string }) {
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 }}>
      <Text style={{
        fontSize: 11, fontWeight: '700', color: Colors.textMuted,
        letterSpacing: 0.9, textTransform: 'uppercase',
      }}>
        {children}
      </Text>
    </View>
  );
}

export function Card({
  children,
  padding = 0,
  backgroundColor = Colors.card,
  borderColor = Colors.cardBorder,
}: {
  children: React.ReactNode;
  padding?: number;
  backgroundColor?: string;
  borderColor?: string;
}) {
  return (
    <View style={{
      backgroundColor,
      borderRadius: 16,
      borderWidth: 1,
      borderColor,
      padding,
      marginHorizontal: 20,
      overflow: 'hidden',
    }}>
      {children}
    </View>
  );
}

export function Row({
  icon, iconColor, iconBg, title, subtitle, right, onClick, onLongPress, border = true, pressable = true, separatorColor = Colors.separator, tourPressId,
}: {
  icon: string;
  iconColor?: string;
  iconBg?: string;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  onClick?: () => void;
  onLongPress?: () => void;
  border?: boolean;
  pressable?: boolean;
  separatorColor?: string;
  tourPressId?: string; // Blades introduction: tänder cyan tryck-markering när rundturen pekar hit
}) {
  const content = (
    <View style={{
      flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16, gap: 14,
      borderBottomWidth: border ? 0.5 : 0, borderBottomColor: separatorColor,
    }}>
      {tourPressId ? <TourPress id={tourPressId} radius={0} /> : null}
      {iconBg ? (
        <View style={{
          width: 32, height: 32, borderRadius: 8,
          backgroundColor: iconBg, alignItems: 'center', justifyContent: 'center',
        }}>
          <Ionicons name={icon as any} size={16} color={iconColor ?? Colors.textPrimary} />
        </View>
      ) : (
        <Ionicons name={icon as any} size={18} color={iconColor ?? Colors.textPrimary} />
      )}
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: Colors.textPrimary }}>{title}</Text>
        {subtitle ? <Text style={{ fontSize: 12, color: Colors.textMuted, marginTop: 2 }}>{subtitle}</Text> : null}
      </View>
      {right ?? (onClick ? <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} /> : null)}
    </View>
  );

  if ((!pressable || !onClick) && !onLongPress) return content;
  return <TouchableOpacity onPress={onClick} onLongPress={onLongPress} delayLongPress={600} activeOpacity={0.7}>{content}</TouchableOpacity>;
}

export function CollapsibleSectionHeader({
  children,
  expanded,
  onPress,
  onLongPress,
  tourPressId,
  right,
}: {
  children: string;
  expanded: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  tourPressId?: string; // Blades introduction: cyan tryck-markering när rundturen pekar hit
  right?: React.ReactNode; // valfritt innehåll till höger om etiketten (t.ex. app-version på ABOUT)
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      onLongPress={onLongPress}
      activeOpacity={0.7}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 20,
        marginTop: 16,
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: Colors.card,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.cardBorder,
      }}
    >
      {tourPressId ? <TourPress id={tourPressId} radius={12} /> : null}
      <Text style={{
        flex: 1,
        fontSize: 12, fontWeight: '700', color: expanded ? Colors.gold : Colors.textPrimary,
        letterSpacing: 0.8, textTransform: 'uppercase',
      }}>
        {children}
      </Text>
      {right != null ? <View style={{ marginLeft: 8 }}>{right}</View> : null}
      <Ionicons
        name={expanded ? 'chevron-down' : 'chevron-forward'}
        size={16}
        color={expanded ? Colors.gold : Colors.primary}
        style={{ marginLeft: 8 }}
      />
    </TouchableOpacity>
  );
}
