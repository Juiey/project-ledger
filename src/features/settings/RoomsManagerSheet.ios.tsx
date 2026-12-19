import {
  Button,
  ContextMenu,
  Divider,
  HStack,
  Image,
  List,
  NavigationStack,
  ProgressView,
  Section,
  Spacer,
  Text,
  TextField,
  Toolbar,
  ToolbarItem,
  useNativeState,
  VStack,
} from '@expo/ui/swift-ui';
import {
  buttonStyle,
  disabled,
  environment,
  font,
  foregroundStyle,
  lineLimit,
  listStyle,
  navigationBarTitleDisplayMode,
  navigationTitle,
  onSubmit,
  padding,
  submitLabel,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useEffect, useRef, useState } from 'react';

import { type LedgerStore } from '../../db/ledger-store';
import { generateRoomIncomeTitle } from '../../ledger/rules';
import { type RoomRecord } from '../../ledger/types';
import { getErrorMessage, useStoreRevision } from '../shared/useLedgerData';

type RoomsManagerSheetContentProps = {
  store: LedgerStore;
  onClose: () => void;
};

function applySwiftUIMove<T>(
  items: readonly T[],
  sourceIndices: number[],
  destination: number,
): T[] {
  const validSources = Array.from(
    new Set(sourceIndices.filter(i => Number.isInteger(i) && i >= 0 && i < items.length)),
  ).sort((a, b) => a - b);

  if (validSources.length === 0) {
    return [...items];
  }

  const sourceSet = new Set(validSources);
  const moving = validSources.map(i => items[i]);
  const remaining = items.filter((_, idx) => !sourceSet.has(idx));
  const removedBeforeDest = validSources.filter(i => i < destination).length;
  const insertAt = Math.max(0, Math.min(remaining.length, destination - removedBeforeDest));
  remaining.splice(insertAt, 0, ...moving);
  return remaining;
}

export function RoomsManagerSheetContent({ store, onClose }: RoomsManagerSheetContentProps) {
  const revision = useStoreRevision(store);
  const newNameState = useNativeState('');
  const renameState = useNativeState('');

  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const loadRooms = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    try {
      const next = await store.listRooms();
      if (reqId !== reqIdRef.current) return;
      setRooms(next);
      if (next.length === 0) {
        setEditing(false);
      }
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(getErrorMessage(err, '读取常用房间失败'));
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [store]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms, revision]);

  const handleAddRoom = useCallback(async () => {
    if (submitting) return;
    const trimmed = newName.trim();
    if (trimmed.length === 0) {
      setError('请填写房间名称');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await store.createRoom({ name: trimmed });
      newNameState.set('');
      setNewName('');
    } catch (err) {
      setError(getErrorMessage(err, '添加房间失败，请重试'));
    } finally {
      setSubmitting(false);
    }
  }, [newName, newNameState, store, submitting]);

  const startRename = useCallback(
    (room: RoomRecord) => {
      setError(null);
      setEditing(false);
      setRenamingId(room.id);
      setRenameText(room.name);
      renameState.set(room.name);
    },
    [renameState],
  );

  const cancelRename = useCallback(() => {
    setRenamingId(null);
    setRenameText('');
    renameState.set('');
    setError(null);
  }, [renameState]);

  const handleConfirmRename = useCallback(
    async (roomId: string) => {
      if (submitting) return;
      const trimmed = renameText.trim();
      if (trimmed.length === 0) {
        setError('请填写房间名称');
        return;
      }

      setError(null);
      setSubmitting(true);
      try {
        await store.updateRoom({ id: roomId, name: trimmed });
        setRenamingId(null);
        setRenameText('');
        renameState.set('');
      } catch (err) {
        setError(getErrorMessage(err, '重命名房间失败'));
      } finally {
        setSubmitting(false);
      }
    },
    [renameState, renameText, store, submitting],
  );

  const handleDeleteRoom = useCallback(
    async (roomId: string) => {
      if (submitting) return;
      setError(null);
      setSubmitting(true);
      try {
        if (renamingId === roomId) {
          setRenamingId(null);
          setRenameText('');
          renameState.set('');
        }
        await store.deleteRoom(roomId);
      } catch (err) {
        setError(getErrorMessage(err, '删除房间失败'));
        void loadRooms();
      } finally {
        setSubmitting(false);
      }
    },
    [loadRooms, renameState, renamingId, store, submitting],
  );

  const handleDeleteByIndices = useCallback(
    async (indices: number[]) => {
      const ids = indices
        .map(idx => rooms[idx]?.id)
        .filter((id): id is string => Boolean(id));
      if (ids.length === 0 || submitting) return;

      setError(null);
      setSubmitting(true);
      setRooms(prev => prev.filter((_, idx) => !indices.includes(idx)));
      try {
        for (const id of ids) {
          if (renamingId === id) {
            setRenamingId(null);
            setRenameText('');
            renameState.set('');
          }
          await store.deleteRoom(id);
        }
      } catch (err) {
        setError(getErrorMessage(err, '删除房间失败'));
        void loadRooms();
      } finally {
        setSubmitting(false);
      }
    },
    [loadRooms, renameState, renamingId, rooms, store, submitting],
  );

  const handleMove = useCallback(
    async (sourceIndices: number[], destination: number) => {
      if (submitting) return;
      const reordered = applySwiftUIMove(rooms, sourceIndices, destination);
      const changed =
        reordered.length === rooms.length &&
        reordered.some((item, idx) => item.id !== rooms[idx]?.id);
      if (!changed) return;

      setError(null);
      setRooms(reordered);
      setSubmitting(true);
      try {
        await store.reorderRooms(reordered.map(r => r.id));
      } catch (err) {
        setError(getErrorMessage(err, '调整房间顺序失败'));
        void loadRooms();
      } finally {
        setSubmitting(false);
      }
    },
    [loadRooms, rooms, store, submitting],
  );

  const handleMoveByDelta = useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (submitting || toIndex < 0 || toIndex >= rooms.length || fromIndex === toIndex) {
        return;
      }
      const next = [...rooms];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return;
      next.splice(toIndex, 0, moved);

      setError(null);
      setRooms(next);
      setSubmitting(true);
      try {
        await store.reorderRooms(next.map(r => r.id));
      } catch (err) {
        setError(getErrorMessage(err, '调整房间顺序失败'));
        void loadRooms();
      } finally {
        setSubmitting(false);
      }
    },
    [loadRooms, rooms, store, submitting],
  );

  return (
    <NavigationStack>
      <Toolbar
        modifiers={[
          navigationTitle('常用房间管理'),
          navigationBarTitleDisplayMode('inline'),
        ]}>
        <List
          modifiers={[
            listStyle('insetGrouped'),
            environment('editMode', editing ? 'active' : 'inactive'),
          ]}>
          <Section
            title="添加常用房间"
            footer={
              <Text>
                添加后可在“记收入”时一键点选房间号；左滑可删除，点右上角“排序”可拖动调整显示顺序，长按房间可重命名或移动。删除常用房间不会影响已有流水记录。
              </Text>
            }>
            <HStack spacing={10} alignment="center">
              <TextField
                text={newNameState}
                placeholder="输入房间号，如 888、VIP1"
                onTextChange={val => {
                  setNewName(val);
                  if (error) setError(null);
                }}
                modifiers={[
                  submitLabel('done'),
                  onSubmit(() => {
                    void handleAddRoom();
                  }),
                ]}
              />
              <Button
                label={submitting ? '处理中…' : '添加'}
                onPress={() => void handleAddRoom()}
                modifiers={[
                  buttonStyle('borderedProminent'),
                  disabled(submitting || newName.trim().length === 0),
                ]}
              />
            </HStack>

            {error ? (
              <HStack spacing={6}>
                <Image
                  systemName="exclamationmark.circle.fill"
                  modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}
                />
                <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle('red')]}>
                  {error}
                </Text>
              </HStack>
            ) : null}
          </Section>

          <Section title={rooms.length > 0 ? `常用房间（${rooms.length} 个）` : '常用房间'}>
            {loading && rooms.length === 0 ? (
              <HStack spacing={10} modifiers={[padding({ vertical: 6 })]}>
                <ProgressView />
                <Text
                  modifiers={[
                    font({ textStyle: 'subheadline' }),
                    foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                  ]}>
                  正在加载房间列表…
                </Text>
              </HStack>
            ) : rooms.length === 0 ? (
              <Text
                modifiers={[
                  font({ textStyle: 'subheadline' }),
                  foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                  padding({ vertical: 4 }),
                ]}>
                暂未设置常用房间，可在上方输入房间号添加。
              </Text>
            ) : (
              <List.ForEach
                data={rooms}
                keyExtractor={r => r.id}
                recycling={false}
                onDelete={indices => void handleDeleteByIndices(indices)}
                onMove={(sourceIndices, destination) => void handleMove(sourceIndices, destination)}>
                {({ item: room, index }) =>
                  renamingId === room.id ? (
                    <HStack spacing={8} alignment="center">
                      <TextField
                        text={renameState}
                        placeholder="房间名称"
                        autoFocus
                        onTextChange={val => {
                          setRenameText(val);
                          if (error) setError(null);
                        }}
                        modifiers={[
                          submitLabel('done'),
                          onSubmit(() => {
                            void handleConfirmRename(room.id);
                          }),
                        ]}
                      />
                      <Button
                        label="保存"
                        onPress={() => void handleConfirmRename(room.id)}
                        modifiers={[
                          buttonStyle('borderedProminent'),
                          disabled(submitting || renameText.trim().length === 0),
                        ]}
                      />
                      <Button
                        label="取消"
                        role="cancel"
                        onPress={cancelRename}
                        modifiers={[buttonStyle('borderless'), disabled(submitting)]}
                      />
                    </HStack>
                  ) : (
                    <ContextMenu>
                      <ContextMenu.Trigger>
                        <HStack spacing={10} alignment="center" modifiers={[padding({ vertical: 2 })]}>
                          <Image
                            systemName="door.left.hand.closed"
                            modifiers={[font({ textStyle: 'body' }), foregroundStyle('blue')]}
                          />
                          <VStack alignment="leading" spacing={2}>
                            <Text
                              modifiers={[
                                font({ textStyle: 'body', weight: 'medium' }),
                                lineLimit(1),
                              ]}>
                              {room.name}
                            </Text>
                            <Text
                              modifiers={[
                                font({ textStyle: 'caption' }),
                                foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
                                lineLimit(1),
                              ]}>
                              默认名称：{generateRoomIncomeTitle(room.name)}
                            </Text>
                          </VStack>
                          <Spacer />
                        </HStack>
                      </ContextMenu.Trigger>
                      <ContextMenu.Items>
                        <Button
                          label="重命名"
                          systemImage="pencil"
                          onPress={() => startRename(room)}
                        />
                        {index > 0 ? (
                          <Button
                            label="上移"
                            systemImage="arrow.up"
                            onPress={() => void handleMoveByDelta(index, index - 1)}
                          />
                        ) : null}
                        {index < rooms.length - 1 ? (
                          <Button
                            label="下移"
                            systemImage="arrow.down"
                            onPress={() => void handleMoveByDelta(index, index + 1)}
                          />
                        ) : null}
                        <Divider />
                        <Button
                          label="删除"
                          systemImage="trash"
                          role="destructive"
                          onPress={() => void handleDeleteRoom(room.id)}
                        />
                      </ContextMenu.Items>
                    </ContextMenu>
                  )
                }
              </List.ForEach>
            )}
          </Section>
        </List>

        <Toolbar.Content>
          <ToolbarItem placement="topBarLeading">
            <Button
              label="关闭"
              role="cancel"
              onPress={onClose}
              modifiers={[disabled(submitting)]}
            />
          </ToolbarItem>
          <ToolbarItem placement="topBarTrailing">
            <Button
              label={editing ? '完成' : '排序'}
              onPress={() => {
                if (renamingId !== null) {
                  cancelRename();
                }
                setEditing(prev => !prev);
              }}
              modifiers={[disabled(rooms.length === 0 || submitting)]}
            />
          </ToolbarItem>
        </Toolbar.Content>
      </Toolbar>
    </NavigationStack>
  );
}
