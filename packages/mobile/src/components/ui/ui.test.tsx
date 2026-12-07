import React from 'react';
import { Text } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { ScreenHeader } from './ScreenHeader';
import { SectionHeader } from './SectionHeader';
import { MoreInfo } from './MoreInfo';
import { Collapsible, ListRow } from './SettingsGroup';
import { typography, touch } from '@/theme/tokens';
import { MainNavBar } from '@/components/MainNavBar';

jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: React.ReactNode }) => children }));

describe('common components (UI step 7)', () => {
  it('ScreenHeader: large title with header role', () => {
    render(<ScreenHeader testID="h" title="Ajustes" icon="settings" />);
    const title = screen.getByTestId('h-title');
    expect(title.props.children).toBe('Ajustes');
    expect(title.props.accessibilityRole).toBe('header');
    expect(title).toHaveStyle({ fontSize: typography.screenTitle });
  });

  it('SectionHeader: section title and optional line', () => {
    render(<SectionHeader title="Averías" icon="warning-outline" subtitle="Testigo y códigos" />);
    expect(screen.getByText('Averías')).toHaveStyle({ fontSize: typography.sectionTitle });
    expect(screen.getByText('Testigo y códigos')).toBeTruthy();
  });

  it('MoreInfo: the long text is folded until pressed', () => {
    render(<MoreInfo testID="m">Explicación larga</MoreInfo>);
    expect(screen.queryByText('Explicación larga')).toBeNull();
    fireEvent.press(screen.getByTestId('m-toggle'));
    expect(screen.getByText('Explicación larga')).toBeTruthy();
    expect(screen.getByTestId('m-toggle')).toHaveStyle({ minHeight: touch.minTarget });
  });

  it('Collapsible: only mounts the content when open', () => {
    render(
      <Collapsible toggleTestID="t" testID="b" title="Desarrollador" icon="code-slash-outline">
        <Text>dentro</Text>
      </Collapsible>
    );
    expect(screen.queryByTestId('b')).toBeNull();
    fireEvent.press(screen.getByTestId('t'));
    expect(screen.getByText('dentro')).toBeTruthy();
    expect(screen.getByTestId('t').props.accessibilityState).toEqual({ expanded: true });
  });

  it('ListRow: touch area >= 48 dp', () => {
    const onPress = jest.fn();
    render(<ListRow testID="r" icon="list-outline" title="Fila" onPress={onPress} />);
    fireEvent.press(screen.getByTestId('r'));
    expect(onPress).toHaveBeenCalled();
    expect(screen.getByTestId('r')).toHaveStyle({ minHeight: 64 });
  });

  it('MainNavBar: the active tab has a filled icon; the others, an outline', () => {
    render(<MainNavBar current="Health" onNavigate={jest.fn()} />);
    const iconName = (id: string): unknown => screen.UNSAFE_root.findAll((n: { props: Record<string, unknown> }) => n.props.testID === id && n.props.name !== undefined)[0]?.props.name;
    expect(iconName('main-nav-Health-icon')).toBe('car');
    expect(iconName('main-nav-Explorer-icon')).toBe('list-outline');
  });

  it('SPEC 0072 AC1: four tabs in the order En vivo, Coche, Datos, Ajustes', () => {
    render(<MainNavBar current="Home" onNavigate={jest.fn()} />);
    const tabs = screen.getByTestId('main-nav').props.children as ReadonlyArray<{ key: string }>;
    expect(tabs.map((t) => t.key)).toEqual(['Home', 'Health', 'Explorer', 'Settings']);
    for (const label of ['En vivo', 'Coche', 'Datos', 'Ajustes']) expect(screen.getByText(label)).toBeTruthy();
  });
});
