import type { NetworkInterfaceInfo } from 'os';
import {
  listLanIpv4Addresses,
  formatAccessUrls,
  getAccessUrls
} from '@/infrastructure/network_interfaces';

/**
 * Builds a minimal NetworkInterfaceInfo mock. All fields required by the
 * Node typings are filled with dummy values except the ones under test
 * (address, family, internal), per the contract's guidance in
 * specs/active/0022_contract.md §1.
 */
function mockInterfaceInfo(
  overrides: Partial<NetworkInterfaceInfo> & Pick<NetworkInterfaceInfo, 'address' | 'family' | 'internal'>
): NetworkInterfaceInfo {
  return {
    netmask: '255.255.255.0',
    mac: '00:00:00:00:00:00',
    cidr: null,
    ...overrides
  } as NetworkInterfaceInfo;
}

describe('listLanIpv4Addresses (CA1)', () => {
  it('returns the IPv4 address of an active non-internal Wi-Fi interface', () => {
    const interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = {
      'Wi-Fi': [
        mockInterfaceInfo({ address: '192.168.1.42', family: 'IPv4', internal: false })
      ]
    };

    const result = listLanIpv4Addresses(interfaces);

    expect(result).toEqual(['192.168.1.42']);
  });

  it('returns an empty array when only loopback is present', () => {
    const interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = {
      'Loopback Pseudo-Interface 1': [
        mockInterfaceInfo({ address: '127.0.0.1', family: 'IPv4', internal: true })
      ]
    };

    const result = listLanIpv4Addresses(interfaces);

    expect(result).toEqual([]);
  });

  it('returns only the non-internal IPv4 addresses, in order, when the map has multiple interfaces (IPv4 non-internal, internal, and IPv6)', () => {
    const interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = {
      'Wi-Fi': [
        mockInterfaceInfo({ address: '192.168.1.42', family: 'IPv4', internal: false }),
        mockInterfaceInfo({ address: 'fe80::1', family: 'IPv6', internal: false })
      ],
      'Ethernet': [
        mockInterfaceInfo({ address: '10.0.0.5', family: 'IPv4', internal: false })
      ],
      'Loopback Pseudo-Interface 1': [
        mockInterfaceInfo({ address: '127.0.0.1', family: 'IPv4', internal: true })
      ]
    };

    const result = listLanIpv4Addresses(interfaces);

    expect(result).toEqual(['192.168.1.42', '10.0.0.5']);
  });

  it('does not throw and omits entries whose value is undefined (a key without interfaces)', () => {
    const interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = {
      'Wi-Fi': [
        mockInterfaceInfo({ address: '192.168.1.42', family: 'IPv4', internal: false })
      ],
      'Disabled Adapter': undefined
    };

    expect(() => listLanIpv4Addresses(interfaces)).not.toThrow();
    expect(listLanIpv4Addresses(interfaces)).toEqual(['192.168.1.42']);
  });

  it('returns an empty array for an empty interfaces map', () => {
    const result = listLanIpv4Addresses({});

    expect(result).toEqual([]);
  });
});

describe('formatAccessUrls (CA2)', () => {
  it('returns only the localhost URL when there are no IPs', () => {
    const result = formatAccessUrls([], 3000);

    expect(result).toEqual(['http://localhost:3000']);
  });

  it('returns localhost first followed by a URL for a single IP', () => {
    const result = formatAccessUrls(['192.168.1.42'], 3000);

    expect(result).toEqual(['http://localhost:3000', 'http://192.168.1.42:3000']);
  });

  it('returns localhost first followed by one URL per IP, preserving order, for multiple IPs', () => {
    const result = formatAccessUrls(['192.168.1.42', '10.0.0.5'], 8080);

    expect(result).toEqual([
      'http://localhost:8080',
      'http://192.168.1.42:8080',
      'http://10.0.0.5:8080'
    ]);
  });
});

describe('getAccessUrls (combinator)', () => {
  it('is equivalent to applying listLanIpv4Addresses then formatAccessUrls', () => {
    const interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = {
      'Wi-Fi': [
        mockInterfaceInfo({ address: '192.168.1.42', family: 'IPv4', internal: false })
      ],
      'Ethernet': [
        mockInterfaceInfo({ address: '10.0.0.5', family: 'IPv4', internal: false })
      ],
      'Loopback Pseudo-Interface 1': [
        mockInterfaceInfo({ address: '127.0.0.1', family: 'IPv4', internal: true })
      ]
    };
    const port = 3000;

    const combined = getAccessUrls(interfaces, port);
    const chained = formatAccessUrls(listLanIpv4Addresses(interfaces), port);

    expect(combined).toEqual(chained);
    expect(combined).toEqual([
      'http://localhost:3000',
      'http://192.168.1.42:3000',
      'http://10.0.0.5:3000'
    ]);
  });

  it('returns only the localhost URL when there are no LAN interfaces', () => {
    const interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = {
      'Loopback Pseudo-Interface 1': [
        mockInterfaceInfo({ address: '127.0.0.1', family: 'IPv4', internal: true })
      ]
    };

    const result = getAccessUrls(interfaces, 3000);

    expect(result).toEqual(['http://localhost:3000']);
  });
});
