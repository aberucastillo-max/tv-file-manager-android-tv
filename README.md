# TV File Manager (React Native para Android TV)

Aplicación para **Android TV / Google TV** inspirada en la interfaz oscura con barra lateral y enfoque D-Pad de **TV File Manager**, construida con **React Native (`react-native-tvos`) + módulos nativos Kotlin**.

## Funcionalidades incluidas

- **Detección automática de discos USB / externos**: Detecta memorias y discos conectados a la TV en tiempo real y ofrece un modal inmediato para **Reproducir todo el disco**, abrir la biblioteca o explorar archivos.
- **Gestor de archivos completo**:
  - Vistas en **Cuadrícula**, **Lista** y **Detalles**, ordenamiento (Nombre, Fecha, Tamaño, Tipo) y búsqueda.
  - **Copiar**, **Mover / Cortar**, **Pegar** (incluso entre almacenamiento interno y USB), **Renombrar**, **Eliminar**, **Crear carpetas**, **Favoritos** y **Extraer archivos ZIP**.
  - **Miniaturas en tiempo real de TODOS los videos e imágenes** generadas en RAM (`MediaMetadataRetriever` y `BitmapFactory` en caché `LruCache` en memoria) — **sin guardar datos de video ni caché de miniaturas en el disco**.
  - Visor de imágenes a pantalla completa con navegación Anterior / Siguiente.
- **Biblioteca de Videos sin guardado de datos**:
  - Escanea el disco USB o almacenamiento interno exclusivamente en memoria RAM.
  - Filtra por disco y por carpeta, con botón **▶ Reproducir todo el disco** y **🔀 Aleatorio**.
- **Reproductor de Video integrado (ExoPlayer / Media3)**:
  - Reproduce directamente desde `file://` sin copiar ni cachear videos.
  - Controles optimizados para control remoto (Pausar/Reanudar, -15s/+15s, Anterior/Siguiente, Repetir todo el disco / Repetir 1, avance automático al siguiente video y panel lateral de lista de reproducción).
- **Recibir archivos desde el teléfono (Wi-Fi + QR)**:
  - Inicia un servidor HTTP local (`NanoHTTPD`) en la TV y muestra un **código QR** y URL (`http://IP:8080`).
  - Permite subir APKs, videos, fotos o documentos desde el navegador de cualquier celular directo a Descargas o al disco USB, con botones inmediatos para **Instalar APK** o **Ver video**.
- **Instalador de APKs**:
  - Escanea archivos `.apk` en Descargas, Recibidos y discos USB e instala con `FileProvider` y manejo del permiso de fuentes desconocidas.

## Requisitos para compilar el APK

1. **Node.js 18+** (`https://nodejs.org/`)
2. **Android Studio** (con Android SDK 35 y JDK 17)

## Cómo compilar e instalar en Android TV

```bash
# 1. Instalar dependencias
npm install

# 2. Compilar APK de depuración (o usar Android Studio abriendo la carpeta /android)
npm run android:debug

# 3. O compilar APK release
npm run android:release
```

El APK generado quedará en:
- `android/app/build/outputs/apk/debug/app-debug.apk`
- `android/app/build/outputs/apk/release/app-release.apk`

Para instalarlo directamente por ADB en tu TV:
```bash
adb connect <IP_DE_TU_TV>:5555
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```
