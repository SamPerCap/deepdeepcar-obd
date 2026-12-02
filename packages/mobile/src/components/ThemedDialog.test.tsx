/**
 * ThemedDialog — pop-up con el sistema de diseño Revlink (no el Alert nativo,
 * que usaría el tema del SO). Verifica el tema (tokens de color por variante) y
 * el ciclo mostrar/cerrar.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { ThemedDialog } from './ThemedDialog';
import { colors } from '@/theme/tokens';

describe('ThemedDialog', () => {
  it('no renderiza nada cuando visible es false', () => {
    render(<ThemedDialog visible={false} title="T" message="M" onClose={jest.fn()} />);
    expect(screen.queryByTestId('themed-dialog')).toBeNull();
  });

  it('muestra título y mensaje cuando visible', () => {
    render(<ThemedDialog visible variant="success" title="Conexión correcta" message="Conectado a Vgate" onClose={jest.fn()} />);
    expect(screen.getByTestId('themed-dialog-title')).toHaveTextContent('Conexión correcta');
    expect(screen.getByTestId('themed-dialog-message')).toHaveTextContent('Conectado a Vgate');
  });

  it('usa el color de éxito del tema (no un hex del SO) en la variante success', () => {
    render(<ThemedDialog visible variant="success" title="OK" message="M" onClose={jest.fn()} />);
    expect(screen.getByTestId('themed-dialog-title')).toHaveStyle({ color: colors.success });
  });

  it('usa el color de peligro del tema en la variante error', () => {
    render(<ThemedDialog visible variant="error" title="Error" message="M" onClose={jest.fn()} />);
    expect(screen.getByTestId('themed-dialog-title')).toHaveStyle({ color: colors.danger });
  });

  it('llama onClose al pulsar el botón de confirmar', () => {
    const onClose = jest.fn();
    render(<ThemedDialog visible title="T" message="M" onClose={onClose} />);
    fireEvent.press(screen.getByTestId('themed-dialog-confirm'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('no usa colores de la paleta vieja del scaffold', () => {
    const { toJSON } = render(<ThemedDialog visible variant="error" title="T" message="M" onClose={jest.fn()} />);
    const rendered = JSON.stringify(toJSON());
    for (const hex of ['#2f6fed', '#c62828', '#666', '#eee']) {
      expect(rendered).not.toContain(hex);
    }
  });
});
