package com.retromedia.simulator;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

@CapacitorPlugin(
    name = "MediaGallery",
    permissions = {
        @Permission(
            alias = "legacyStorage",
            strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }
        )
    }
)
public class MediaGalleryPlugin extends Plugin {

    @PluginMethod
    public void saveToGallery(PluginCall call) {
        String fileUri = call.getString("fileUri");
        String filename = call.getString("filename");
        if (fileUri == null || fileUri.trim().isEmpty()) {
            call.reject("Missing fileUri");
            return;
        }
        if (filename == null || filename.trim().isEmpty()) {
            call.reject("Missing filename");
            return;
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            getPermissionState("legacyStorage") != PermissionState.GRANTED) {
            requestPermissionForAlias("legacyStorage", call, "legacyStoragePermCallback");
            return;
        }

        performSave(call);
    }

    @PermissionCallback
    private void legacyStoragePermCallback(PluginCall call) {
        if (getPermissionState("legacyStorage") == PermissionState.GRANTED) {
            performSave(call);
        } else {
            call.reject("需要存储权限才能直接保存到相册。");
        }
    }

    private void performSave(PluginCall call) {
        String fileUri = call.getString("fileUri", "");
        String rawFilename = call.getString("filename", "retro-export.png");
        String mimeType = call.getString("mimeType", "image/png");
        String rawAlbum = call.getString("album", "RetroMediaSim");

        String safeFilename = sanitizeSegment(rawFilename, "retro-export.png");
        String safeAlbum = sanitizeSegment(rawAlbum, "RetroMediaSim");
        boolean isVideo = mimeType != null && mimeType.toLowerCase().startsWith("video/");

        File sourceFile = resolveSourceFile(fileUri);
        if (sourceFile == null || !sourceFile.exists() || !sourceFile.isFile()) {
            call.reject("待保存的缓存文件不存在: " + fileUri);
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            saveWithMediaStoreQ(call, sourceFile, safeFilename, mimeType, safeAlbum, isVideo);
        } else {
            saveLegacyPublicDir(call, sourceFile, safeFilename, mimeType, safeAlbum, isVideo);
        }
    }

    private void saveWithMediaStoreQ(
        PluginCall call,
        File sourceFile,
        String filename,
        String mimeType,
        String album,
        boolean isVideo
    ) {
        ContentResolver resolver = getContext().getContentResolver();
        String baseDir = isVideo ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES;
        String relativePath = baseDir + "/" + album;

        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath);
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);

        Uri collection = isVideo
            ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);

        Uri inserted = resolver.insert(collection, values);
        if (inserted == null) {
            call.reject("系统 MediaStore 创建媒体条目失败。");
            return;
        }

        try (
            InputStream in = new FileInputStream(sourceFile);
            OutputStream out = resolver.openOutputStream(inserted)
        ) {
            if (out == null) {
                resolver.delete(inserted, null, null);
                call.reject("无法打开相册输出流。");
                return;
            }
            copyStream(in, out);
            out.flush();
        } catch (IOException ex) {
            resolver.delete(inserted, null, null);
            call.reject("写入相册失败: " + ex.getMessage(), ex);
            return;
        }

        ContentValues done = new ContentValues();
        done.put(MediaStore.MediaColumns.IS_PENDING, 0);
        resolver.update(inserted, done, null, null);

        JSObject ret = new JSObject();
        ret.put("uri", inserted.toString());
        ret.put("album", relativePath);
        ret.put("filename", filename);
        call.resolve(ret);
    }

    @SuppressWarnings("deprecation")
    private void saveLegacyPublicDir(
        PluginCall call,
        File sourceFile,
        String filename,
        String mimeType,
        String album,
        boolean isVideo
    ) {
        String baseType = isVideo ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES;
        File publicDir = Environment.getExternalStoragePublicDirectory(baseType);
        File targetDir = new File(publicDir, album);
        if (!targetDir.exists() && !targetDir.mkdirs()) {
            call.reject("无法创建相册目录: " + targetDir.getAbsolutePath());
            return;
        }

        File outFile = uniqueFile(targetDir, filename);
        try (
            InputStream in = new FileInputStream(sourceFile);
            OutputStream out = new FileOutputStream(outFile)
        ) {
            copyStream(in, out);
            out.flush();
        } catch (IOException ex) {
            call.reject("写入相册失败: " + ex.getMessage(), ex);
            return;
        }

        MediaScannerConnection.scanFile(
            getContext(),
            new String[] { outFile.getAbsolutePath() },
            new String[] { mimeType },
            null
        );

        JSObject ret = new JSObject();
        ret.put("uri", Uri.fromFile(outFile).toString());
        ret.put("album", baseType + "/" + album);
        ret.put("filename", outFile.getName());
        call.resolve(ret);
    }

    private static File resolveSourceFile(String fileUri) {
        if (fileUri == null) return null;
        if (fileUri.startsWith("file://")) {
            Uri parsed = Uri.parse(fileUri);
            String path = parsed.getPath();
            return path != null ? new File(path) : null;
        }
        return new File(fileUri);
    }

    private static String sanitizeSegment(String value, String fallback) {
        if (value == null) return fallback;
        String cleaned = value.trim().replaceAll("[\\\\/:*?\"<>|]", "_");
        return cleaned.isEmpty() ? fallback : cleaned;
    }

    private static File uniqueFile(File dir, String filename) {
        File candidate = new File(dir, filename);
        if (!candidate.exists()) return candidate;
        int dot = filename.lastIndexOf('.');
        String base = dot > 0 ? filename.substring(0, dot) : filename;
        String ext = dot > 0 ? filename.substring(dot) : "";
        for (int i = 2; i < 1000; i++) {
            File next = new File(dir, base + "_" + i + ext);
            if (!next.exists()) return next;
        }
        return new File(dir, base + "_" + System.currentTimeMillis() + ext);
    }

    private static void copyStream(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[65536];
        int read;
        while ((read = in.read(buf)) != -1) {
            out.write(buf, 0, read);
        }
    }
}
