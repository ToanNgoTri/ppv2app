import SelectDropdown from 'react-native-select-dropdown';
import { useState, useEffect, useRef } from 'react';
import {
  Text,
  TextInput,
  View,
  TouchableOpacity,
  FlatList,
  Keyboard,
  StyleSheet,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from './lib.js';
import { useNetInfo } from '@react-native-community/netinfo';

import MicButton from './component/MicButton.js';
import { useFormUndo, onlyInputsChanged } from '../utils/useFormUndo';
import HistoryButtons from './component/HistoryButtons.js';

// Cột boolean: ô điều kiện là hai nút bấm true/false thay vì ô gõ chữ.
// Nhãn hiển thị cho từng trạng thái.
const BOOLEAN_LABELS = {
  GIOITINH: { true: 'NAM', false: 'NỮ' },
  VANGNHA: { true: 'VẮNG', false: 'KHÔNG' },
  DELETED: { true: 'ĐÃ XÓA', false: 'CHƯA XÓA' },
};

// Hai màn trong tab "Tìm công dân": thường trú và tạm trú. Bảng tạm trú có
// schema giống hệt bảng thường trú nên dùng chung màn tìm kiếm, chỉ khác tên bảng.
const MODES = [
  { key: 'thuongtru', label: 'Thường trú', table: 'population' },
  { key: 'tamtru', label: 'Tạm trú', table: 'tamtru' },
];

// Trường tìm kiếm. Bảng tạm trú không có số hộ thật, cha/mẹ, dân tộc, tôn giáo
// (bản kết xuất không có) nên bỏ khỏi danh sách; thay bằng nơi tạm trú và ngày đến.
const TITLE_THUONGTRU = [
  'HOTEN',
  'SOHOK',
  'QUANHE',
  'NAMSINH',
  'GIOITINH',
  'DANTOC',
  'TONGIAO',
  'CCCD',
  'SDT',
  'NOITHTRU',
  'TENCHA',
  'TENME',
  'VANGNHA',
  'DELETED',
  'GHICHU',
];
const TITLE_TAMTRU = [
  'HOTEN',
  'NAMSINH',
  'GIOITINH',
  'CCCD',
  'NOITAMTRU',
  'NOITHTRU',
  'NGAYDEN',
  'GHICHU',
];

export function Population() {
  const [mode, setMode] = useState('thuongtru');
  const listRefs = useRef({});

  // Thanh tab gọi global.SearchPopulationRef để cuộn lên đầu khi bấm lại tab;
  // chuyển lời gọi tới danh sách của màn đang hiện.
  useEffect(() => {
    global.SearchPopulationRef = {
      scrollToOffset: opts => listRefs.current[mode]?.scrollToOffset(opts),
    };
  }, [mode]);

  // Cả hai màn cùng được dựng, chỉ ẩn màn không chọn, để giữ bộ lọc và kết
  // quả tìm khi chuyển qua lại.
  return MODES.map(m => (
    <View
      key={m.key}
      style={{ flex: 1, display: mode === m.key ? 'flex' : 'none' }}
    >
      <PopulationSearch
        table={m.table}
        mode={mode}
        onChangeMode={setMode}
        listRef={ref => {
          listRefs.current[m.key] = ref;
        }}
      />
    </View>
  ));
}

function PopulationSearch({ table, mode, onChangeMode, listRef }) {
  const laTamTru = table === 'tamtru';

  const [input1, setInput1] = useState('');
  const [input2, setInput2] = useState('');
  const [input3, setInput3] = useState('');

  const [titleFilter1, setTitleFilter1] = useState('HOTEN');
  const [titleFilter2, setTitleFilter2] = useState('HOTEN');
  const [titleFilter3, setTitleFilter3] = useState('HOTEN');

  const [loading, setLoading] = useState(false);
  const [searchResult, setSearchResult] = useState([]);
  const navigation = useNavigation();

  const [visibleFilters, setVisibleFilters] = useState(1);

  const [resetKey, setResetKey] = useState(0);
  const flatListRef = useRef(null);

  const insets = useSafeAreaInsets(); // lất chiều cao để manu top iphone

  const netInfo = useNetInfo();
  let internetConnected = netInfo.isConnected;

  useEffect(() => {
    async function getUser() {
      const { data: user } = await supabase.auth.getUser();
      // console.log('auth.uid():', user.user?.id);
    }
    getUser();

  }, []);

  function Item({ item, index }) {
    const isEven = index % 2 === 0;

    return (
      <TouchableOpacity
        onPress={() =>
          navigation.push('getOneFamily', {
            screen: item['SOHOK'],
            CCCD: item['CCCD'],
            table,
          })
        }
        style={{
          // Nhân khẩu đã xóa (DELETED): nền xám, mờ đi — ưu tiên trên mọi màu khác
          backgroundColor: item['DELETED']
            ? '#BDBDBD'
            : item['CRIMINALRECORD']
            ? '#90CAF9'
            : item['VANGNHA']
            ? '#ffcccc'
            : isEven
            ? '#F8F9FA'
            : '#E9ECEF',
          opacity: item['DELETED'] ? 0.6 : 1,
          marginVertical: 6,
          padding: 12,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: '#DEE2E6',
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.1,
          shadowRadius: 3,
          elevation: 2,
        }}
      >
        {/* STT và số hồ sơ */}
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            marginBottom: 6,
          }}
        >
          <Text style={{ fontSize: 12, color: '#6C757D' }}>
            STT: {index}
            {item['DELETED'] ? '  •  ĐÃ XÓA' : ''}
          </Text>
          {!laTamTru && (
            <Text style={{ fontSize: 12, color: '#6C757D' }}>
              Số HSHK: {item['SOHOK']}
            </Text>
          )}
        </View>

        {/* Họ tên nổi bật */}
        <Text
          style={{
            fontSize: 16,
            fontWeight: '700',
            color: '#212529',
            marginBottom: 4,
          }}
        >
          {item['HOTEN']}
        </Text>

        {/* Thông tin chi tiết */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          <Text style={styles.infoText}>Ngày sinh: {item['NAMSINH']}</Text>
          <Text style={styles.infoText}>
            Giới tính: {item['GIOITINH'] ? 'Nam' : 'Nữ'}
          </Text>
          {laTamTru ? (
            <>
              <Text style={styles.infoText}>CCCD: {item['CCCD']}</Text>
              <Text style={styles.infoText}>Ngày đến: {item['NGAYDEN']}</Text>
              <Text style={styles.infoText}>
                Nơi tạm trú: {item['NOITAMTRU']}
              </Text>
              <Text style={styles.infoText}>Thường trú: {item['NOITHTRU']}</Text>
            </>
          ) : (
            <>
              <Text style={styles.infoText}>Cha: {item['TENCHA']}</Text>
              <Text style={styles.infoText}>Mẹ: {item['TENME']}</Text>
              <Text style={styles.infoText}>Dân tộc: {item['DANTOC']}</Text>
              <Text style={styles.infoText}>Tôn giáo: {item['TONGIAO']}</Text>
              <Text style={styles.infoText}>CCCD: {item['CCCD']}</Text>
              <Text style={styles.infoText}>Địa chỉ: {item['NOITHTRU']}</Text>
              <Text style={styles.infoText}>
                Nơi ở hiện tại: {item['NOIOHIENTAI']}
              </Text>
              <Text style={styles.infoText}>
                VẮNG NHÀ: {item['VANGNHA'] ? 'VẮNG' : 'KHÔNG'}
              </Text>
            </>
          )}
          {/* Tạm trú không theo dõi SĐT, vắng nhà */}
          {!laTamTru && !!item['SDT'] && (
            <Text
              style={{
                ...styles.infoText,
                fontWeight: '600',
                color: '#007AFF', // nhìn giống link
                textDecorationLine: 'underline',
              }}
              onPress={() => callPhone(item['SDT'])}
            >
              SĐT: {item['SDT']}
            </Text>
          )}
          {item['GHICHU'] && (
            <Text
              style={{
                ...styles.infoText,
              }}
            >
              Ghi chú: {item['GHICHU']}
            </Text>
          )}
        </View>
      </TouchableOpacity>
    );
  }
  const searchSeq = useRef(0);
  const currentSnapshot = () => ({
    titles: [titleFilter1, titleFilter2, titleFilter3],
    inputs: [input1, input2, input3],
    visible: visibleFilters,
  });

  // Đặt lại ô lọc theo snapshot (không tìm).
  function applySnapshot(snap) {
    setTitleFilter1(snap.titles[0]);
    setTitleFilter2(snap.titles[1]);
    setTitleFilter3(snap.titles[2]);
    setInput1(snap.inputs[0]);
    setInput2(snap.inputs[1]);
    setInput3(snap.inputs[2]);
    setVisibleFilters(snap.visible);
    setResetKey(prev => prev + 1);
  }

  // Nút ◀ ▶: hoàn tác / làm lại thao tác trên ô nhập và thêm/bớt trường.
  const undo = useFormUndo(currentSnapshot(), applySnapshot, {
    isTyping: onlyInputsChanged,
  });

async function pushToSearch(snap = currentSnapshot()) {
  // Tìm theo snapshot truyền vào (không đọc state) để lúc vừa điền bộ lọc từ
  // nơi khác (vd. màn Nhận diện) tìm đúng giá trị mới, không phải state cũ.
  const [titleFilter1, titleFilter2, titleFilter3] = snap.titles;
  const [input1, input2, input3] = snap.inputs;
  const seq = ++searchSeq.current;

  flatListRef.current?.scrollToOffset({ offset: 0 });

  Keyboard.dismiss();
  setLoading(true);

  // 👉 Hàm xử lý từng filter
  const applyFilter = (query, field, value) => {
    // ✅ Boolean fields → giá trị là true/false từ nút bấm. false lấy cả dòng
    // NULL (danh sách vẫn hiện NULL là "Nữ"/"KHÔNG") nên dùng "is not true".
    if (BOOLEAN_LABELS[field]) {
      if (typeof value !== 'boolean') return query;
      return value ? query.eq(field, true) : query.not(field, 'is', true);
    }

    if (!value) return query;

    // ✅ SOHOK → exact
    if (field === "SOHOK") {
      return query.eq(field, value);
    }

    // ✅ SĐT → bỏ mọi ký tự không phải số rồi tìm gần đúng. Số lưu trong máy là
    // dãy số liền, còn người dùng hay gõ (hoặc đọc) thành "0912 345 678".
    if (field === "SDT") {
      const digits = value.replace(/\D/g, "");
      if (!digits) return query;
      return query.ilike(field, `%${digits}%`);
    }

    // ✅ Năm sinh / ngày đến (cùng dạng DD/MM/YYYY) → format + fuzzy
    if (field === "NAMSINH" || field === "NGAYDEN") {
      const formatted = value.match(/\.|,|-/gim)
        ? value.replace(/\.|,|-/gim, "/")
        : value.length <= 4
        ? value
        : value.length < 8
        ? value.replace(/^(\d{2})(\d{4})$/, "$1/$2")
        : value.replace(/^(\d{2})(\d{2})(\d{4})$/, "$1/$2/$3");

      return query.ilike(field, `%${formatted}%`);
    }

    // ✅ Default → fuzzy
    return query.ilike(field, `%${value}%`);
  };

  // 👉 Dựng query với 3 input
  const buildQuery = () => {
    let query = supabase.from(table).select("*");
    query = applyFilter(query, titleFilter1, input1);
    query = applyFilter(query, titleFilter2, input2);
    query = applyFilter(query, titleFilter3, input3);
    return query;
  };

  // PostgREST giới hạn 1000 dòng/lần -> phân trang để lấy đủ kết quả
  const PAGE = 1000;
  let all = [];
  for (let offset = 0; offset < 500000; offset += PAGE) {
    const { data, error } = await buildQuery().range(offset, offset + PAGE - 1);
    if (error) {
      console.log("Search error:", error);
      break;
    }
    const batch = data || [];
    all = all.concat(batch);
    if (batch.length < PAGE) break; // hết dữ liệu
  }

  // Đã có lần tìm mới hơn (bấm Tìm liên tục) → bỏ kết quả cũ này.
  if (seq !== searchSeq.current) return;

  // Nhân khẩu còn lên đầu, đã xóa xuống cuối. Sắp sau khi gom đủ các trang
  // (sort ổn định nên thứ tự trong mỗi nhóm giữ nguyên).
  all.sort((a, b) => Number(!!a.DELETED) - Number(!!b.DELETED));
  setSearchResult(all);
  setLoading(false);
}

  const title = laTamTru ? TITLE_TAMTRU : TITLE_THUONGTRU;


    const callPhone = phone => {
      if (!phone) return;
      Linking.openURL(`tel:${phone}`);
    };
  

  return (
    <>
      {!internetConnected && (
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            opacity: 0.7,
            backgroundColor: 'black',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 10,
          }}
        >
          <Text
            style={{
              color: 'white',
              marginBottom: 15,
              fontWeight: 'bold',
            }}
          >
            Vui lòng kiểm tra kết nối mạng ...
          </Text>
          <ActivityIndicator size="large" color="white"></ActivityIndicator>
        </View>
      )}

      <View
        style={{
          alignItems: 'center',
          backgroundColor: '#008080',
          paddingTop: insets.top + 10,
          paddingBottom: 6,
          borderBottomWidth: 1,
          borderBottomColor: '#004d4d',
        }}
      >
        {/* Chuyển giữa tìm thường trú và tạm trú */}
        <View
          style={{
            width: '95%',
            height: 32,
            flexDirection: 'row',
            marginBottom: 8,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: '#004d4d',
            overflow: 'hidden',
          }}
        >
          {MODES.map(m => {
            const on = mode === m.key;
            return (
              <TouchableOpacity
                key={m.key}
                activeOpacity={0.8}
                onPress={() => onChangeMode(m.key)}
                style={{
                  flex: 1,
                  justifyContent: 'center',
                  alignItems: 'center',
                  backgroundColor: on ? '#fff' : '#006666',
                }}
              >
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: on ? 'bold' : '500',
                    color: on ? '#006666' : '#e0f2f1',
                  }}
                >
                  {m.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* 🔍 Bộ lọc 3 dòng */}
        <View
          style={{
            width: '95%',
            backgroundColor: '#fff',
            borderRadius: 12,
            // paddingVertical: 10,
            paddingHorizontal: 10,
            shadowColor: '#000',
            shadowOpacity: 0.1,
            shadowRadius: 5,
            elevation: 3,
          }}
        >
          {[1, 2, 3].slice(0, visibleFilters).map(num => {
            const currentTitle =
              num === 1
                ? titleFilter1
                : num === 2
                ? titleFilter2
                : titleFilter3;

            // console.log('currentTitle:',currentTitle);

            const currentInput =
              num === 1 ? input1 : num === 2 ? input2 : input3;
            const setCurrentInput =
              num === 1 ? setInput1 : num === 2 ? setInput2 : setInput3;

            const keyboardType = ['NAMSINH', 'NGAYDEN', 'CCCD', 'SDT'].includes(
              currentTitle,
            )
              ? 'numeric'
              : 'default';

            const CapitalBool = ['NAMSINH', 'NGAYDEN', 'SDT'].includes(currentTitle)
              ? 'none'
              : 'characters';

            return (
              <View
                key={num}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  marginBottom: 8,
                  height: 40,
                  marginTop: num == 1 ? 8 : 0,
                }}
              >
                <SelectDropdown
                  key={resetKey + num}
                  data={title}
                  onSelect={selectedItem => {
                    if (num === 1) setTitleFilter1(selectedItem);
                    if (num === 2) setTitleFilter2(selectedItem);
                    if (num === 3) setTitleFilter3(selectedItem);
                    // Đổi giữa cột chữ và cột boolean thì giá trị cũ không
                    // còn hợp kiểu: cột boolean mặc định true, cột chữ để trống.
                    if (BOOLEAN_LABELS[selectedItem]) setCurrentInput(true);
                    else if (typeof currentInput === 'boolean')
                      setCurrentInput('');
                  }}
                  renderButton={selectedItem => (
                    <View
                      style={{
                        backgroundColor: '#e0f2f1',
                        borderRadius: 8,
                        paddingVertical: 6,
                        paddingHorizontal: 8,
                        borderWidth: 1,
                        borderColor: '#ccc',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          color: '#006666',
                          fontWeight: '600',
                        }}
                      >
                        {currentTitle} ▼
                      </Text>
                    </View>
                  )}
                  renderItem={(item, index, isSelected) => (
                    <View
                      style={{
                        paddingVertical: 6,
                        paddingHorizontal: 10,
                        backgroundColor: isSelected ? '#d0f0ef' : '#fff',
                      }}
                    >
                      <Text style={{ fontSize: 13, color: '#004d4d' }}>
                        {item}
                      </Text>
                    </View>
                  )}
                  dropdownStyle={{
                    borderRadius: 8,
                    backgroundColor: '#fff',
                    borderWidth: 1,
                    borderColor: '#ccc',
                  }}
                />

                {BOOLEAN_LABELS[currentTitle] ? (
                  <View
                    style={{
                      flexDirection: 'row',
                      flex: 1,
                      height: 40,
                      marginLeft: 8,
                    }}
                  >
                    {[true, false].map(val => {
                      const on = currentInput === val;
                      return (
                        <TouchableOpacity
                          key={String(val)}
                          onPress={() => setCurrentInput(val)}
                          style={{
                            flex: 1,
                            justifyContent: 'center',
                            alignItems: 'center',
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: on ? '#00695c' : '#ccc',
                            backgroundColor: on ? '#00b894' : '#f9f9f9',
                            marginLeft: val ? 0 : 6,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: '600',
                              color: on ? '#fff' : '#555',
                            }}
                          >
                            {BOOLEAN_LABELS[currentTitle][val]}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: '#f9f9f9',
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: '#ccc',
                    paddingLeft: 10,
                    height: 40,
                    flex: 1,
                    marginLeft: 8,

                  }}
                >
                  <TextInput
                    style={{
                      flex: 1,
                      fontSize: 13,
                      color: '#333',
                    }}
                    value={currentInput}
                    onChangeText={setCurrentInput}
                    autoCapitalize={CapitalBool}
                    keyboardType={keyboardType} // ✅ tự đổi theo titleFilter
                    placeholder={
                      !['NAMSINH', 'NGAYDEN'].includes(currentTitle)
                        ? 'Nhập từ khóa...'
                        : "Dùng . , - hoặc viết liền để thay '/'"
                    }
                    placeholderTextColor="#999"
                    selectTextOnFocus={true}
                    onSubmitEditing={() => pushToSearch()}
                  />
                  <MicButton
                    value={currentInput}
                    onChangeText={setCurrentInput}
                    transform={text => text.toUpperCase()}
                  />
                </View>
                )}
              </View>
              // </View>
            );
          })}
        </View>

        {/* 🔘 Nút X và Search */}
        <View
          style={{
            width: '95%',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 10,
          }}
        >
          <TouchableOpacity
            style={{
              backgroundColor: '#e74c3c',
              width: 35,
              height: 35,
              borderRadius: 22.5,
              alignItems: 'center',
              justifyContent: 'center',
              elevation: 3,
              marginRight: 10,
            }}
            onPress={() => {
              setInput1('');
              setInput2('');
              setInput3('');
              setTitleFilter1('HOTEN');
              setTitleFilter2('HOTEN');
              setTitleFilter3('HOTEN');
              setResetKey(prev => prev + 1);
            }}
          >
            <Text style={{ color: '#fff', fontSize: 18, fontWeight: 'bold' }}>
              X
            </Text>
          </TouchableOpacity>
          {visibleFilters < 3 ? (
            <TouchableOpacity
              onPress={() => setVisibleFilters(prev => Math.min(prev + 1, 3))}
              style={{
                paddingHorizontal: 10,
                height: 35,
                borderRadius: 8,
                justifyContent: 'center',
                alignItems: 'center',
                backgroundColor: '#04c9dfff',
              }}
            >
              <Text
                style={{ color: 'white', fontSize: 13, fontWeight: 'bold' }}
              >
                + Thêm
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={() => setVisibleFilters(prev => Math.min(prev - 2))}
              style={{
                paddingHorizontal: 10,
                height: 35,
                borderRadius: 8,
                justifyContent: 'center',
                alignItems: 'center',
                backgroundColor: '#b79902ff',
              }}
            >
              <Text
                style={{ color: 'white', fontSize: 13, fontWeight: 'bold' }}
              >
                Đóng
              </Text>
            </TouchableOpacity>
          )}

          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={{ color: '#fff', fontSize: 14 }}>
              Kết quả:{' '}
              <Text style={{ fontWeight: 'bold' }}>{searchResult.length}</Text>
            </Text>
          </View>

          <HistoryButtons
            canBack={undo.canUndo}
            canForward={undo.canRedo}
            onBack={undo.undo}
            onForward={undo.redo}
            color="#00695c"
            size={32}
            style={{ marginLeft: 0, marginRight: 8 }}
          />
          <TouchableOpacity
            style={{
              backgroundColor: '#00b894',
              borderRadius: 22.5,
              paddingHorizontal: 10,
              height: 45,
              justifyContent: 'center',
              alignItems: 'center',
              borderWidth: 1,
              borderColor: '#00695c',
              elevation: 3,
            }}
            onPress={() => pushToSearch()}
          >
            <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 15 }}>
              Search
            </Text>
          </TouchableOpacity>
        </View>
      </View>
      {loading && (
        <Text
          style={{
            textAlign: 'center',
            fontWeight: 'bold',
            fontSize: 16,
            backgroundColor: 'black',
            color: 'white',
            padding: 5,
          }}
        >
          Đang tải ...
        </Text>
      )}

      <View
        style={{
          paddingLeft: 20,
          paddingRight: 20,
          marginBottom: 168 + (visibleFilters - 1) * 48 + insets.top,
        }}
      >
        {searchResult.length ? (
          <FlatList
            onScrollBeginDrag={() => Keyboard.dismiss()}
            // ref={()=>{FlatListToScroll}}
            ref={ref => {
              flatListRef.current = ref;
              listRef(ref);
            }}
            data={searchResult}
            renderItem={(item, index) => (
              <Item item={item.item} index={item.index + 1} />
            )}
          />
        ) : (
          <TouchableOpacity
            style={{
              height: '100%',
              width: '100%',
              // backgroundColor:'red'
            }}
            onPress={() => Keyboard.dismiss()}
          ></TouchableOpacity>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  dropdownButtonStyle: {
    width: '100%',
    height: 20,
    backgroundColor: '#E9ECEF',
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    textAlign: 'center',
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  dropdownButtonTxtStyle: {
    flex: 1,
    fontSize: 9,
    fontWeight: '500',
    color: '#151E26',
    textAlign: 'center',
    // backgroundColor:'red',
    // display:'flex',
    // flex:1,
    // width:'120%',
  },
  dropdownMenuStyle: {
    backgroundColor: '#E9ECEF',
    borderRadius: 8,
  },
  dropdownItemStyle: {
    width: '100%',
    flexDirection: 'row',
    paddingHorizontal: 3,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 5,
    borderBottomColor: 'black',
    borderBottomWidth: 1,
  },
  dropdownItemTxtStyle: {
    flex: 1,
    fontSize: 11,
    fontWeight: '500',
    color: '#151E26',
  },
  infoText: {
    fontSize: 13,
    color: '#495057',
    width: '50%', // chia 2 cột
    marginBottom: 2,
  },
});
