/**
 * SPEC 0026 (§3.5) — DevicesScreen REWRITE. `handleSelect` now establishes the
 * full ELM327/UDS stack (establishSession, which internally calls
 * createVgateStack + connector.connect + handler.openSession('extended'))
 * instead of raw BLEScanner.connect(), and persists locally via
 * device_repository.saveDevice (no HTTP). Scanning itself (scan()/
 * onDeviceFound/onError) is untouched and still goes through BLEScanner.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { useDeviceStore } from '@/store/device_store';
import { colors } from '@/theme/tokens';

const mockScan = jest.fn();
const mockOnDeviceFound = jest.fn();
const mockOnError = jest.fn();
/** Puerta previa al escaneo: adaptador encendido (por defecto sí, salvo test que lo niegue). */
const mockIsBluetoothOn = jest.fn();
/** Diálogo nativo de encendido del BT cuando está apagado. */
const mockEnableBluetooth = jest.fn();
/** El clasificador real se sustituye para dirigir la rama de ubicación desde el test. */
const mockIsLocationServicesDisabledError = jest.fn();

/** Notificador de fin de escaneo (onScanStopped) + cancelación (stopScan). */
const mockOnScanStopped = jest.fn();
const mockStopScan = jest.fn();

jest.mock('@/services/ble_scanner', () => ({
  BLEScanner: jest.fn().mockImplementation(() => ({
    scan: mockScan,
    connect: jest.fn(),
    onDeviceFound: mockOnDeviceFound,
    onError: mockOnError,
    onScanStopped: mockOnScanStopped,
    stopScan: mockStopScan,
    isBluetoothOn: mockIsBluetoothOn,
    enableBluetooth: mockEnableBluetooth
  })),
  isLocationServicesDisabledError: (e: unknown) => mockIsLocationServicesDisabledError(e)
}));

/** Puertas previas al escaneo: permisos de runtime + abrir ajustes de ubicación. */
const mockEnsureBlePermissions = jest.fn();
const mockOpenLocationSettings = jest.fn();
jest.mock('@/services/ble_permissions', () => ({
  ensureBlePermissions: () => mockEnsureBlePermissions(),
  openLocationSettings: () => mockOpenLocationSettings()
}));

const mockConnect = jest.fn();
const mockOpenSession = jest.fn();
// SPEC 0044: establishSession elige el pipe vía selectPipeFactory (lee ajustes de SQLite) — aquí, pipe real.
jest.mock('@/services/session_pipe_selector', () => ({
  DEMO_ADDRESS: 'DEMO',
  selectPipeFactory: jest.fn(async () => (createReal: () => unknown) => createReal())
}));

jest.mock('@/infrastructure/ble/vgate_stack', () => ({
  createVgateStack: () => ({
    connector: { connect: mockConnect, disconnect: jest.fn(), sendAllEcu: jest.fn(async () => [{ ecu: '7E8', data: Buffer.from('410018000000', 'hex') }]), send: jest.fn(async () => Buffer.from('410018000000', 'hex')) },
    handler: { openSession: mockOpenSession, readDataByIdentifier: jest.fn(), setKeepAliveRunner: jest.fn() }
  })
}));

const mockSaveDevice = jest.fn();
/** Último adaptador conectado (persistido): por defecto ninguno. */
const mockGetSavedDevices = jest.fn();
jest.mock('@/services/device_repository', () => ({
  saveDevice: (...args: unknown[]) => mockSaveDevice(...args),
  getSavedDevices: () => mockGetSavedDevices()
}));

// SPEC 0029: establishSession() now logs via @/lib/logger, which without this
// mock reaches the real (unmocked) expo-sqlite execAsync and throws async.
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn()
}));

import { DevicesScreen } from './DevicesScreen';

describe('DevicesScreen (SPEC 0026 — unified connection stack)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockScan.mockResolvedValue(undefined);
    mockEnsureBlePermissions.mockResolvedValue({ granted: true });
    mockIsBluetoothOn.mockResolvedValue(true);
    mockEnableBluetooth.mockResolvedValue(true);
    mockIsLocationServicesDisabledError.mockReturnValue(false);
    mockOpenLocationSettings.mockResolvedValue(true);
    mockConnect.mockResolvedValue(undefined);
    mockOpenSession.mockResolvedValue(undefined);
    mockSaveDevice.mockResolvedValue({ address: 'device-1', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 1 });
    mockGetSavedDevices.mockResolvedValue([]);
    useDeviceStore.setState({
      connectionStatus: 'disconnected',
      connectedDeviceName: null,
      devices: [],
      selectedDevice: null,
      isConnecting: false,
      activeSession: null
    });
  });

  it('renders without crashing', () => {
    expect(() => render(<DevicesScreen />)).not.toThrow();
  });

  it('renders the "Escanear dispositivos" button', () => {
    render(<DevicesScreen />);
    expect(screen.getByText('Escanear dispositivos')).toBeTruthy();
  });

  it('starts a scan when the button is pressed (RF1, unchanged)', async () => {
    render(<DevicesScreen />);
    fireEvent.press(screen.getByText('Escanear dispositivos'));

    await waitFor(() => {
      expect(mockScan).toHaveBeenCalledTimes(1);
    });
  });

  describe('puertas previas al escaneo (permisos + adaptador)', () => {
    it('pide los permisos de runtime antes de escanear', async () => {
      render(<DevicesScreen />);
      fireEvent.press(screen.getByText('Escanear dispositivos'));

      await waitFor(() => {
        expect(mockEnsureBlePermissions).toHaveBeenCalledTimes(1);
      });
      expect(mockScan).toHaveBeenCalledTimes(1);
    });

    it('no escanea y muestra el mensaje del servicio cuando faltan permisos', async () => {
      mockEnsureBlePermissions.mockResolvedValue({ granted: false, message: 'Permisos bloqueados, ve a Ajustes' });

      render(<DevicesScreen />);
      fireEvent.press(screen.getByText('Escanear dispositivos'));

      await waitFor(() => {
        expect(screen.getByText('Permisos bloqueados, ve a Ajustes')).toBeTruthy();
      });
      expect(mockScan).not.toHaveBeenCalled();
      expect(mockIsBluetoothOn).not.toHaveBeenCalled();
    });

    it('ofrece encender el BT con el diálogo nativo y escanea si el usuario acepta', async () => {
      mockIsBluetoothOn.mockResolvedValue(false);
      mockEnableBluetooth.mockResolvedValue(true);

      render(<DevicesScreen />);
      fireEvent.press(screen.getByText('Escanear dispositivos'));

      await waitFor(() => {
        expect(mockEnableBluetooth).toHaveBeenCalledTimes(1);
      });
      expect(mockScan).toHaveBeenCalledTimes(1);
    });

    it('avisa solo si el BT sigue apagado tras rechazar el diálogo', async () => {
      mockIsBluetoothOn.mockResolvedValue(false);
      mockEnableBluetooth.mockResolvedValue(false);

      render(<DevicesScreen />);
      fireEvent.press(screen.getByText('Escanear dispositivos'));

      await waitFor(() => {
        expect(screen.getByText(/Bluetooth sigue apagado/)).toBeTruthy();
      });
      expect(mockScan).not.toHaveBeenCalled();
    });

    it('limpia el aviso de una puerta fallida al reintentar con todo correcto', async () => {
      mockIsBluetoothOn.mockResolvedValueOnce(false);
      mockEnableBluetooth.mockResolvedValueOnce(false);
      render(<DevicesScreen />);

      fireEvent.press(screen.getByText('Escanear dispositivos'));
      await waitFor(() => expect(screen.getByText(/Bluetooth sigue apagado/)).toBeTruthy());

      fireEvent.press(screen.getByText('Escanear dispositivos'));
      await waitFor(() => expect(mockScan).toHaveBeenCalledTimes(1));
      expect(screen.queryByText(/Bluetooth sigue apagado/)).toBeNull();
    });
  });

  describe('servicios de ubicación apagados (error 601 del escaneo)', () => {
    /** Simula que el escaneo dispara onError con el fallo de ubicación. */
    function armLocationServicesError(): void {
      mockIsLocationServicesDisabledError.mockReturnValue(true);
      mockOnError.mockImplementation((listener: (e: Error) => void) => {
        listener(new Error('Location services are disabled'));
      });
    }

    it('muestra el mensaje de ubicación y el botón de ajustes en vez del error crudo', async () => {
      armLocationServicesError();

      render(<DevicesScreen />);
      fireEvent.press(screen.getByText('Escanear dispositivos'));

      await waitFor(() => {
        expect(screen.getByText(/Ubicación del sistema está apagada/)).toBeTruthy();
      });
      expect(screen.getByTestId('open-location-settings')).toBeTruthy();
    });

    it('abre los ajustes de ubicación al pulsar el botón', async () => {
      armLocationServicesError();

      render(<DevicesScreen />);
      fireEvent.press(screen.getByText('Escanear dispositivos'));
      await waitFor(() => expect(screen.getByTestId('open-location-settings')).toBeTruthy());

      fireEvent.press(screen.getByTestId('open-location-settings'));
      await waitFor(() => expect(mockOpenLocationSettings).toHaveBeenCalledTimes(1));
    });

    it('no muestra el botón de ubicación para un error de escaneo cualquiera', async () => {
      mockIsLocationServicesDisabledError.mockReturnValue(false);
      mockOnError.mockImplementation((listener: (e: Error) => void) => {
        listener(new Error('Some other BLE error'));
      });

      render(<DevicesScreen />);
      fireEvent.press(screen.getByText('Escanear dispositivos'));

      await waitFor(() => expect(screen.getByText('Algo ha fallado. Reintenta; si se repite, exporta el diagnóstico desde Ajustes.')).toBeTruthy());
      expect(screen.queryByTestId('open-location-settings')).toBeNull();
    });
  });

  it('shows discovered devices with name and RSSI (RF3, unchanged)', async () => {
    mockOnDeviceFound.mockImplementation((listener: (d: unknown) => void) => {
      listener({ id: 'device-1', name: 'Vgate iCar Pro', rssi: -45 });
    });

    render(<DevicesScreen />);
    fireEvent.press(screen.getByText('Escanear dispositivos'));

    await waitFor(() => {
      expect(screen.getByText('Vgate iCar Pro')).toBeTruthy();
    });
    expect(screen.getByText('-45 dBm')).toBeTruthy();
  });

  it('renders an empty-state message when no devices were found yet', () => {
    render(<DevicesScreen />);
    expect(screen.getByText('Ningún dispositivo encontrado todavía.')).toBeTruthy();
  });

  it('muestra dispositivos con cualquier nombre (no solo "Vgate") con su dirección', async () => {
    mockOnDeviceFound.mockImplementation((listener: (d: unknown) => void) => {
      listener({ id: 'AA:BB', name: 'OBDII', rssi: -50 });
    });

    render(<DevicesScreen />);
    fireEvent.press(screen.getByText('Escanear dispositivos'));

    await waitFor(() => expect(screen.getByText('OBDII')).toBeTruthy());
    expect(screen.getByText('AA:BB')).toBeTruthy(); // la dirección siempre visible
  });

  it('un dispositivo sin nombre se muestra como "Dispositivo sin nombre" + dirección', async () => {
    mockOnDeviceFound.mockImplementation((listener: (d: unknown) => void) => {
      listener({ id: 'CC:DD', name: null, rssi: -66 });
    });

    render(<DevicesScreen />);
    fireEvent.press(screen.getByText('Escanear dispositivos'));

    // oculto por defecto (no es adaptador OBD probable); aparece al pedir todos
    await waitFor(() => expect(screen.getByText(/Mostrar todos los dispositivos \(1 ocultos\)/)).toBeTruthy());
    expect(screen.queryByText('Dispositivo sin nombre')).toBeNull();
    fireEvent(screen.getByTestId('show-all-devices-toggle'), 'valueChange', true);
    expect(screen.getByText('Dispositivo sin nombre')).toBeTruthy();
    expect(screen.getByText('CC:DD')).toBeTruthy();
  });

  it('ordena los dispositivos por señal (RSSI más fuerte primero) dentro de cada sección', () => {
    useDeviceStore.setState({
      devices: [
        { id: 'far', address: 'far', name: 'OBD Lejano', rssi: -90 },
        { id: 'near', address: 'near', name: 'OBD Cercano', rssi: -40 },
        { id: 'tv', address: 'tv', name: 'Tele Cercana', rssi: -30 },
        { id: 'band', address: 'band', name: 'Pulsera Lejana', rssi: -95 }
      ]
    });

    render(<DevicesScreen />);
    fireEvent(screen.getByTestId('show-all-devices-toggle'), 'valueChange', true);
    const rows = screen.getAllByText(/Lejan|Cercan/);
    expect(rows.map((r) => r.props.children)).toEqual(['OBD Cercano', 'OBD Lejano', 'Tele Cercana', 'Pulsera Lejana']);
  });

  describe('adaptadores OBD destacados (captura real: IOS-Vlink entre ~20 dispositivos)', () => {
    const realScan = [
      { id: '02:00:00:00:00:01', address: '02:00:00:00:00:01', name: 'IOS-Vlink', rssi: -31 },
      { id: '02:00:00:00:00:02', address: '02:00:00:00:00:02', name: null, rssi: -80 },
      { id: '02:00:00:00:00:03', address: '02:00:00:00:00:03', name: 'Televisor', rssi: -82 },
      { id: '02:00:00:00:00:04', address: '02:00:00:00:00:04', name: null, rssi: -81, serviceUUIDs: ['FFF0'] }
    ];

    it('muestra solo la sección "Adaptadores OBD" con distintivo y oculta el resto por defecto', () => {
      useDeviceStore.setState({ devices: realScan });
      render(<DevicesScreen />);

      expect(screen.getByTestId('device-section-adapters')).toHaveTextContent('Adaptadores OBD');
      expect(screen.getByText('IOS-Vlink')).toBeTruthy();
      expect(screen.getByTestId('device-badge-obd-02:00:00:00:00:01')).toBeTruthy();
      // sin nombre pero con UUID FFF0 → probable OBD
      expect(screen.getByTestId('device-badge-obd-02:00:00:00:00:04')).toBeTruthy();
      expect(screen.queryByText('Televisor')).toBeNull();
      expect(screen.queryByTestId('device-section-others')).toBeNull();
      expect(screen.getByText(/\(2 ocultos\)/)).toBeTruthy();
    });

    it('el conmutador muestra "Otros dispositivos" debajo', () => {
      useDeviceStore.setState({ devices: realScan });
      render(<DevicesScreen />);
      fireEvent(screen.getByTestId('show-all-devices-toggle'), 'valueChange', true);

      expect(screen.getByTestId('device-section-others')).toHaveTextContent('Otros dispositivos');
      expect(screen.getByText('Televisor')).toBeTruthy();
    });

    it('marca el último adaptador usado (persistido) y lo pone primero', async () => {
      mockGetSavedDevices.mockResolvedValue([
        { address: '02:00:00:00:00:04', name: '02:00:00:00:00:04', type: 'BLE', lastConnectedAt: 5 }
      ]);
      useDeviceStore.setState({ devices: realScan });
      render(<DevicesScreen />);

      await waitFor(() => expect(screen.getByTestId('device-badge-last-used-02:00:00:00:00:04')).toBeTruthy());
      const names = screen.getAllByText(/IOS-Vlink|Dispositivo sin nombre/).map((n) => n.props.children);
      expect(names).toEqual(['Dispositivo sin nombre', 'IOS-Vlink']);
    });

    it('si hay dispositivos pero ningún OBD, lo dice y sugiere mostrar todos', () => {
      useDeviceStore.setState({ devices: [realScan[2]] });
      render(<DevicesScreen />);
      expect(screen.getByText(/Ningún adaptador OBD a la vista/)).toBeTruthy();
    });
  });

  describe('caché / dispositivos fantasma', () => {
    it('cada escaneo empieza con la lista vacía (no arrastra los de un escaneo anterior)', async () => {
      mockOnDeviceFound.mockImplementation(() => undefined); // este escaneo no encuentra nada
      useDeviceStore.setState({
        devices: [{ id: 'old', address: 'old', name: 'OBDII de otro sitio', rssi: -50 }]
      });
      render(<DevicesScreen />);
      expect(screen.getByText('OBDII de otro sitio')).toBeTruthy();

      fireEvent.press(screen.getByText('Escanear dispositivos'));

      await waitFor(() => expect(mockScan).toHaveBeenCalled());
      expect(screen.queryByText('OBDII de otro sitio')).toBeNull();
      expect(useDeviceStore.getState().devices).toEqual([]);
    });

    it('mientras escanea, descarta los no vistos en los últimos 10 s', async () => {
      jest.useFakeTimers();
      try {
        let emit: (d: unknown) => void = () => undefined;
        mockOnDeviceFound.mockImplementation((listener: (d: unknown) => void) => {
          emit = listener;
        });
        render(<DevicesScreen />);
        fireEvent.press(screen.getByText('Escanear dispositivos'));
        await waitFor(() => expect(screen.getByTestId('scan-progress')).toBeTruthy());

        act(() => {
          emit({ id: 'gone', name: 'OBDII que se va', rssi: -60, serviceUUIDs: null });
          emit({ id: 'stays', name: 'IOS-Vlink', rssi: -31, serviceUUIDs: null });
        });
        expect(screen.getByText('OBDII que se va')).toBeTruthy();

        // 'stays' sigue anunciándose; 'gone' no vuelve a aparecer
        for (let i = 0; i < 7; i++) {
          act(() => {
            jest.advanceTimersByTime(2000);
            emit({ id: 'stays', name: 'IOS-Vlink', rssi: -31, serviceUUIDs: null });
          });
        }

        expect(screen.queryByText('OBDII que se va')).toBeNull();
        expect(screen.getByText('IOS-Vlink')).toBeTruthy();
      } finally {
        jest.useRealTimers();
      }
    });

    it('al salir de la pantalla con un escaneo en curso, lo para', async () => {
      const { unmount } = render(<DevicesScreen />);
      fireEvent.press(screen.getByText('Escanear dispositivos'));
      await waitFor(() => expect(screen.getByTestId('scan-progress')).toBeTruthy());

      unmount();
      expect(mockStopScan).toHaveBeenCalledTimes(1);
    });
  });

  it('establishes the full ELM327/UDS stack and persists locally when a device is selected (RF0, RF1)', async () => {
    useDeviceStore.setState({
      devices: [{ id: 'device-1', address: 'device-1', name: 'Vgate iCar Pro', rssi: -45 }]
    });

    render(<DevicesScreen />);
    fireEvent.press(screen.getByText('Vgate iCar Pro'));

    await waitFor(() => {
      expect(mockConnect).toHaveBeenCalledWith('device-1');
    });
    expect(mockOpenSession).not.toHaveBeenCalled(); // auditoría C1: UDS se abre bajo demanda, no al conectar
    await waitFor(() => {
      expect(useDeviceStore.getState().connectionStatus).toBe('connected');
    });
    expect(useDeviceStore.getState().activeSession).not.toBeNull();
    expect(mockSaveDevice).toHaveBeenCalledWith({ address: 'device-1', name: 'Vgate iCar Pro', type: 'BLE' });
    // Pop-up temático de éxito con el nombre del dispositivo.
    await waitFor(() => expect(screen.getByTestId('themed-dialog-title')).toHaveTextContent('Conexión correcta'));
    expect(screen.getByTestId('themed-dialog-message').props.children).toContain('Vgate iCar Pro');
  });

  it('stays connected even when saveDevice() fails (best-effort local persist, SPEC 0024 precedent)', async () => {
    mockSaveDevice.mockRejectedValue(new Error('disk full'));
    useDeviceStore.setState({
      devices: [{ id: 'device-1', address: 'device-1', name: 'Vgate iCar Pro', rssi: -45 }]
    });

    render(<DevicesScreen />);
    fireEvent.press(screen.getByText('Vgate iCar Pro'));

    await waitFor(() => {
      expect(mockSaveDevice).toHaveBeenCalled();
    });
    expect(useDeviceStore.getState().connectionStatus).toBe('connected');
  });

  it('shows a connection error and reverts to disconnected + null activeSession when establishSession fails (CA7)', async () => {
    mockConnect.mockRejectedValue(new Error('Connection timeout'));
    useDeviceStore.setState({
      devices: [{ id: 'device-1', address: 'device-1', name: 'Vgate iCar Pro', rssi: -45 }]
    });

    render(<DevicesScreen />);
    fireEvent.press(screen.getByText('Vgate iCar Pro'));

    await waitFor(() => {
      expect(screen.getByTestId('scan-error').props.children).toBe('El coche no respondió a tiempo. Da el contacto y reintenta.');
    });
    expect(useDeviceStore.getState().connectionStatus).toBe('disconnected');
    expect(useDeviceStore.getState().activeSession).toBeNull();
    // Pop-up temático de fallo con el motivo del error.
    await waitFor(() => expect(screen.getByTestId('themed-dialog-title')).toHaveTextContent('No se pudo conectar'));
    expect(screen.getByTestId('themed-dialog-message').props.children).toContain('El coche no respondió a tiempo. Da el contacto y reintenta.');
  });

  it('cierra el pop-up de resultado al pulsar el botón', async () => {
    mockConnect.mockRejectedValue(new Error('Connection timeout'));
    useDeviceStore.setState({
      devices: [{ id: 'device-1', address: 'device-1', name: 'Vgate iCar Pro', rssi: -45 }]
    });

    render(<DevicesScreen />);
    fireEvent.press(screen.getByText('Vgate iCar Pro'));

    await waitFor(() => expect(screen.getByTestId('themed-dialog-confirm')).toBeTruthy());
    fireEvent.press(screen.getByTestId('themed-dialog-confirm'));

    await waitFor(() => expect(screen.queryByTestId('themed-dialog-title')).toBeNull());
  });
});

/**
 * SPEC 0027 (contract §1, §6.1) — Revlink theming (CA1). DevicesScreen must no
 * longer render any hex from the old scaffold palette
 * ['#2f6fed','#fff','#c62828','#e8f0fe','#eee','#666','#999']; every colored
 * node maps to a `theme/tokens.ts` token. Reuses this file's module-level
 * mocks (BLEScanner, vgate_stack, device_repository) and store reset.
 */
describe('DevicesScreen (SPEC 0027 — Revlink theming, CA1)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockScan.mockResolvedValue(undefined);
    mockEnsureBlePermissions.mockResolvedValue({ granted: true });
    mockIsBluetoothOn.mockResolvedValue(true);
    mockEnableBluetooth.mockResolvedValue(true);
    mockIsLocationServicesDisabledError.mockReturnValue(false);
    mockOpenLocationSettings.mockResolvedValue(true);
    mockConnect.mockResolvedValue(undefined);
    mockOpenSession.mockResolvedValue(undefined);
    mockSaveDevice.mockResolvedValue({ address: 'device-1', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 1 });
    useDeviceStore.setState({
      connectionStatus: 'disconnected',
      connectedDeviceName: null,
      devices: [],
      selectedDevice: null,
      isConnecting: false,
      activeSession: null
    });
  });

  it('themes the scan button label with colors.accent', () => {
    render(<DevicesScreen />);
    expect(screen.getByText('Escanear dispositivos')).toHaveStyle({ color: colors.accent });
  });

  it('themes the scan button background with colors.accentDim', () => {
    render(<DevicesScreen />);
    expect(screen.getByTestId('scan-button')).toHaveStyle({ backgroundColor: colors.accentDim });
  });

  it('themes an unselected device row (surface2 bg, fg name, muted rssi)', () => {
    useDeviceStore.setState({
      devices: [{ id: 'device-1', address: 'device-1', name: 'Vgate iCar Pro', rssi: -45 }]
    });

    render(<DevicesScreen />);

    expect(screen.getByText('Vgate iCar Pro')).toHaveStyle({ color: colors.fg });
    expect(screen.getByText('-45 dBm')).toHaveStyle({ color: colors.muted });
    expect(screen.getByTestId('device-row-device-1')).toHaveStyle({ backgroundColor: colors.surface2 });
  });

  it('themes the selected device row with accentDim and its status label with accent', () => {
    const device = { id: 'device-1', address: 'device-1', name: 'Vgate iCar Pro', rssi: -45 };
    useDeviceStore.setState({
      devices: [device],
      selectedDevice: device,
      connectionStatus: 'disconnected'
    });

    render(<DevicesScreen />);

    expect(screen.getByTestId('device-row-device-1')).toHaveStyle({ backgroundColor: colors.accentDim });
    expect(screen.getByText('Desconectado')).toHaveStyle({ color: colors.accent });
  });

  it('themes the empty-state message with colors.muted', () => {
    render(<DevicesScreen />);
    expect(screen.getByText('Ningún dispositivo encontrado todavía.')).toHaveStyle({ color: colors.muted });
  });

  it('themes the connection error text with colors.danger', async () => {
    mockConnect.mockRejectedValue(new Error('Connection timeout'));
    useDeviceStore.setState({
      devices: [{ id: 'device-1', address: 'device-1', name: 'Vgate iCar Pro', rssi: -45 }]
    });

    render(<DevicesScreen />);
    fireEvent.press(screen.getByText('Vgate iCar Pro'));

    await waitFor(() => {
      expect(screen.getByTestId('scan-error')).toHaveStyle({ color: colors.danger });
    });
  });
});
