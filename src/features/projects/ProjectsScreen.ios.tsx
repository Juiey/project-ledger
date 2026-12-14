import {
  Alert,
  Button,
  ContentUnavailableView,
  ContextMenu,
  List,
  NavigationLink,
  Picker,
  ProgressView,
  Section,
  SwipeActions,
  Text,
  Toolbar,
  ToolbarItem,
  useNativeState,
  VStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  buttonStyle,
  font,
  foregroundStyle,
  labelStyle,
  listStyle,
  navigationBarTitleDisplayMode,
  navigationTitle,
  pickerStyle,
  refreshable,
  searchable,
  tag,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { type LedgerStore } from '../../db/ledger-store';
import { type CurrencyCode, DEFAULT_CURRENCY } from '../../ledger/currencies';
import { type ProjectSummary } from '../../ledger/types';
import { ProjectProgressRow } from '../shared/LedgerRows.ios';
import {
  getErrorMessage,
  type LedgerUiActions,
  projectRoute,
  useStoreRevision,
} from '../shared/useLedgerData';

type ProjectsScreenProps = {
  store: LedgerStore;
  currency?: CurrencyCode;
  actions: LedgerUiActions;
  onPreloadProjects?: (projects: ProjectSummary[]) => void;
};

export function ProjectsScreen({
  store,
  currency = DEFAULT_CURRENCY,
  actions,
  onPreloadProjects,
}: ProjectsScreenProps) {
  const revision = useStoreRevision(store);
  const searchState = useNativeState('');
  const [searchText, setSearchText] = useState('');
  const [segment, setSegment] = useState<'active' | 'archived'>('active');
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const load = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    setError(null);
    try {
      const list = await store.listProjects('all');
      if (reqId !== reqIdRef.current) return;
      setProjects(list);
      onPreloadProjects?.(list.slice(0, 20));
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(getErrorMessage(err, '读取项目列表失败'));
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [onPreloadProjects, store]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  const activeProjects = useMemo(
    () => projects.filter(p => p.archivedAt === null),
    [projects],
  );
  const archivedProjects = useMemo(
    () => projects.filter(p => p.archivedAt !== null),
    [projects],
  );

  const visibleProjects = useMemo(() => {
    const base = segment === 'active' ? activeProjects : archivedProjects;
    const q = searchText.trim().toLowerCase();
    if (!q) return base;
    return base.filter(p => p.name.toLowerCase().includes(q));
  }, [activeProjects, archivedProjects, searchText, segment]);

  const handleToggleArchive = useCallback(
    async (project: ProjectSummary) => {
      try {
        await store.setProjectArchived(project.id, project.archivedAt === null);
      } catch (err) {
        setActionError(getErrorMessage(err, '更新项目状态失败'));
      }
    },
    [store],
  );

  const toolbarContent = (
    <Toolbar.Content>
      <ToolbarItem placement="topBarTrailing">
        <Button
          label="新建项目"
          systemImage="plus"
          onPress={actions.openCreateProject}
          modifiers={[labelStyle('iconOnly'), accessibilityLabel('新建项目')]}
        />
      </ToolbarItem>
    </Toolbar.Content>
  );

  const content =
    loading && projects.length === 0 && !error ? (
      <VStack alignment="center" spacing={12}>
        <ProgressView />
        <Text
          modifiers={[
            font({ textStyle: 'subheadline' }),
            foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
          ]}>
          正在加载项目…
        </Text>
      </VStack>
    ) : error ? (
      <ContentUnavailableView
        title="无法读取项目"
        systemImage="exclamationmark.triangle"
        description={error}
        actions={
          <Button
            label="重试"
            onPress={() => {
              setLoading(true);
              void load();
            }}
            modifiers={[buttonStyle('borderedProminent')]}
          />
        }
      />
    ) : (
      <List
        modifiers={[
          listStyle('insetGrouped'),
          refreshable(load),
          searchable(searchState, {
            prompt: '搜索项目名称',
            onChange: setSearchText,
          }),
        ]}>
        <Section>
          <Picker
            label="项目状态"
            selection={segment}
            onSelectionChange={val => {
              if (val === 'active' || val === 'archived') {
                setSegment(val);
              }
            }}
            modifiers={[pickerStyle('segmented')]}>
            <Text modifiers={[tag('active')]}>进行中（{activeProjects.length}）</Text>
            <Text modifiers={[tag('archived')]}>已归档（{archivedProjects.length}）</Text>
          </Picker>
        </Section>

        {visibleProjects.length === 0 ? (
          <Section>
            {searchText.trim().length > 0 ? (
              <ContentUnavailableView
                title="没有匹配的项目"
                systemImage="magnifyingglass"
                description={`在${segment === 'active' ? '进行中' : '已归档'}项目中未找到“${searchText.trim()}”。`}
              />
            ) : segment === 'active' ? (
              <ContentUnavailableView
                title="还没有进行中的项目"
                systemImage="folder.badge.plus"
                description="每个项目可以单独设置预算并追踪净成本，不会扣除手里的资金余额。"
                actions={
                  <Button
                    label="新建项目"
                    onPress={actions.openCreateProject}
                    modifiers={[buttonStyle('borderedProminent')]}
                  />
                }
              />
            ) : (
              <ContentUnavailableView
                title="暂无已归档项目"
                systemImage="archivebox"
                description="完成后的项目可以归档，历史流水与资金统计都会完整保留。"
              />
            )}
          </Section>
        ) : (
          <Section
            title={segment === 'active' ? '进行中' : '已归档'}
            footer={
              segment === 'archived' ? (
                <Text>已归档项目仍保留在总账与历史中，可补记原单退款；新增支出前请先恢复项目。</Text>
              ) : undefined
            }>
            {visibleProjects.map(project => {
              const isArchived = project.archivedAt !== null;
              return (
                <SwipeActions key={project.id}>
                  <ContextMenu>
                    <ContextMenu.Trigger>
                      <NavigationLink value={projectRoute(project.id)}>
                        <ProjectProgressRow project={project} currency={currency} />
                      </NavigationLink>
                    </ContextMenu.Trigger>
                    <ContextMenu.Items>
                      <Button
                        label="调整预算与名称"
                        systemImage="slider.horizontal.3"
                        onPress={() => actions.openEditProject(project)}
                      />
                      <Button
                        label={isArchived ? '恢复项目' : '归档项目'}
                        systemImage={isArchived ? 'arrow.uturn.backward' : 'archivebox'}
                        onPress={() => void handleToggleArchive(project)}
                      />
                    </ContextMenu.Items>
                  </ContextMenu>

                  <SwipeActions.Actions edge="trailing" allowsFullSwipe={false}>
                    <Button
                      label={isArchived ? '恢复' : '归档'}
                      systemImage={isArchived ? 'arrow.uturn.backward' : 'archivebox'}
                      onPress={() => void handleToggleArchive(project)}
                      modifiers={[tint(isArchived ? 'blue' : 'orange')]}
                    />
                    <Button
                      label="调预算"
                      systemImage="pencil"
                      onPress={() => actions.openEditProject(project)}
                      modifiers={[tint('blue')]}
                    />
                  </SwipeActions.Actions>
                </SwipeActions>
              );
            })}
          </Section>
        )}
      </List>
    );

  return (
    <Toolbar
      modifiers={[navigationTitle('项目'), navigationBarTitleDisplayMode('large')]}>
      <Alert
        title="操作未能完成"
        isPresented={actionError !== null}
        onIsPresentedChange={open => {
          if (!open) setActionError(null);
        }}>
        <Alert.Trigger>{content}</Alert.Trigger>
        <Alert.Actions>
          <Button label="知道了" role="cancel" onPress={() => setActionError(null)} />
        </Alert.Actions>
        <Alert.Message>
          <Text>{actionError ?? ''}</Text>
        </Alert.Message>
      </Alert>
      {toolbarContent}
    </Toolbar>
  );
}
