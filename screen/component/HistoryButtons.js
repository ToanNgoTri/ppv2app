import { Text, TouchableOpacity, View } from 'react-native';

// Cặp nút ◀ ▶ hoàn tác / làm lại thao tác trên bộ lọc màn tìm kiếm.
export default function HistoryButtons({
  canBack,
  canForward,
  onBack,
  onForward,
  color = '#198754',
  size = 30,
  style,
}) {
  const btn = (label, enabled, onPress) => (
    <TouchableOpacity
      onPress={onPress}
      disabled={!enabled}
      accessibilityLabel={label === '◀' ? 'Hoàn tác' : 'Làm lại'}
      hitSlop={{ top: 6, bottom: 6, left: 3, right: 3 }}
      style={{
        width: size,
        height: size,
        borderRadius: 8,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: enabled ? color : '#d6d6d6',
      }}
    >
      <Text style={{ color: 'white', fontSize: 13, fontWeight: 'bold' }}>
        {label}
      </Text>
    </TouchableOpacity>
  );

  return (
    <View style={[{ flexDirection: 'row', gap: 4, marginLeft: 6 }, style]}>
      {btn('◀', canBack, onBack)}
      {btn('▶', canForward, onForward)}
    </View>
  );
}
