# Banco del Aula

[English](README.md) · **Español**

**Una forma práctica de enseñar economía y educación financiera en el colegio, con tecnología económica y fácil de conseguir.**

Cada estudiante recibe una tarjeta NFC que funciona como su tarjeta bancaria. En clase, el docente la acerca a un lector USB para pagar "dinero de clase" por asistencia, tareas, participación y trabajo en equipo, o para aplicar los descuentos acordados con el grupo. Luego cada estudiante administra ese dinero en su propia cuenta: ahorra en metas, sigue un presupuesto, lee cápsulas cortas y consulta el extracto de todo lo que pasó.

Todo funciona en **un solo computador, sin internet**. Usa un pequeño servidor en Python, un archivo SQLite y una interfaz web en español e inglés.

![Inicio del estudiante](docs/screenshots/06_student_home_es.png)

## Por qué

Conceptos como ingreso, ahorro, presupuesto o costo de oportunidad cuestan en el tablero. Se entienden mejor cuando el estudiante maneja dinero propio y tiene que tomar decisiones. Las economías de aula son una estrategia conocida, pero las fichas de papel se pierden, se falsifican fácilmente y toma mucho tiempo contarlas. Este proyecto conserva la idea y elimina el papeleo:

- **Experiencia bancaria real.** Tarjeta, cuenta, saldo, extracto y plan de ahorro.
- **Rápido para el docente.** Pagar a un estudiante toma un toque de tarjeta y un clic. Los bonos y descuentos siempre llevan una observación escrita.
- **Transparente y justo.** Ningún movimiento se borra. Los errores se corrigen con una reversión visible, y cada cambio queda en una auditoría.
- **Accesible.** Funciona con equipos que los colegios ya tienen o pueden comprar a bajo costo. No hay suscripciones ni nube, y los datos de los estudiantes nunca salen del computador.

## Qué aprenden

| Concepto | Cómo aparece en la app |
|---|---|
| Ingreso y trabajo | Créditos por puntualidad, tareas, participación y trabajo en equipo; bonos por esfuerzo sostenido |
| Costos y consecuencias | Débitos acordados con el curso (llegada tarde, tarea sin entregar, reposición de tarjeta) |
| Ahorro y metas | Cajitas de ahorro con meta y fecha; la app calcula cuánto ahorrar por semana |
| Planeación en el tiempo | Simulador de ahorro ("¿cuánto tendré en N semanas?") |
| Necesidades vs. deseos, presupuesto | Cápsulas y retos incluidos que pueden dar una recompensa al completarlos (el docente puede editarlos) |
| Registro contable | Extracto e historial completo con fecha, autor y observación |
| Responsabilidad | Correcciones auditadas: nada desaparece |

### Rutina sugerida

1. **Primera semana.** El curso acuerda las normas y los valores en la pestaña *Conceptos*. Cada estudiante abre su cuenta con su tarjeta.
2. **Cada clase.** El docente registra los créditos en el momento, con el lector o eligiendo a los estudiantes de la lista.
3. **Cada semana, unos 10 minutos.** Los estudiantes revisan su extracto, mueven dinero a sus metas y completan una cápsula o un reto.
4. **Fin de periodo.** El curso analiza los reportes (tasa de ahorro, metas cumplidas) y conversa sobre las decisiones que tomó. Si el grupo lo acuerda, el ahorro se puede canjear por privilegios de clase.

## Equipos necesarios

| Elemento | Notas |
|---|---|
| Un computador | Windows o Linux; sirve cualquier portátil. Una segunda pantalla o un video beam ayuda para el puesto de los estudiantes. |
| Un lector NFC USB | Cualquier lector PC/SC de 13,56 MHz. Probado con el ACS ACR1552U; el ACR122U también funciona. |
| Tarjetas NFC | Tarjetas, llaveros o stickers de 13,56 MHz (MIFARE Classic, NTAG…). La app solo lee el identificador de la tarjeta, así que no hay que grabar nada en ellas. |

¿Todavía no tienes lector? La app funciona igual: puedes simular tarjetas desde el mismo computador.

## Instalación

```bash
# Linux (Debian/Ubuntu: apt install pcscd libccid · Arch: pacman -S pcsclite ccid)
sudo systemctl enable --now pcscd.socket

python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
./start.sh                                             # Windows: doble clic en start.bat
```

Se abre http://localhost:8000.

**Antes del primer uso, edita la configuración al inicio de `server.py`.**
- `ADMIN_USERNAME` y `ADMIN_PASSWORD` definen el primer administrador. La contraseña por defecto es de ejemplo: cámbiala.
- `DEFAULT_LANG` define el idioma de los mensajes del servidor y de los datos de ejemplo que se crean la primera vez.
- `INSTITUTION_NAME` es opcional. Si lo llenas, el nombre de tu colegio aparece en las pantallas.
- `GRADES` y `SECTIONS` definen los cursos.

Para simular una tarjeta: `POST /api/simulate-tap {"uid": "047636AB822681"}`.

Para usar la app solo hace falta Python, porque la interfaz compilada (`public/js`) ya viene incluida. Node solo se necesita para modificar el código TypeScript (`npm install` y luego `npm run dev`).

## Personalización

| Qué | Dónde |
|---|---|
| Colores y emblema | `--primary*`, `--accent*` y `--emblem` al inicio de `public/styles.css` |
| Textos | `src/locales/es.ts` y `src/locales/en.ts` |
| Cursos, límites, tiempos | Bloque de configuración de `server.py` |
| Valores, normas, cápsulas | Dentro de la app, en las pestañas *Conceptos* y *Educación* del administrador |

Los detalles técnicos (arquitectura, seguridad, pruebas) están en el [README en inglés](README.md#engineering-highlights).

## Privacidad

La base de datos guarda información de menores de edad. Se queda en el computador del colegio, y los archivos `*.db` y `*.csv` están excluidos de git: nunca subas una base real ni listas de estudiantes. Los nombres de las capturas son ficticios.

## Licencia

[MIT](LICENSE) © Saul Antonio Perez Alean
