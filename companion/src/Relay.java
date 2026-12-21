package app.cadence.partner;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.zip.GZIPInputStream;
import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONException;
import org.json.JSONObject;

final class Relay {
    static final String URL="https://cadence.wisdumdum.com/status";
    /** Most a compressed snapshot may unpack to. The Mac sends at most 360,000 bytes. */
    static final int MAX_PLAIN=4<<20;

    static final class SnapshotResult {
        final JSONObject data;
        final String etag;
        final boolean notModified;

        SnapshotResult(JSONObject data, String etag, boolean notModified) {
            this.data = data;
            this.etag = etag;
            this.notModified = notModified;
        }
    }

    static final class RawResponse {
        final int status;
        final String etag;
        final String body;

        RawResponse(int status, String etag, String body) {
            this.status = status;
            this.etag = etag;
            this.body = body;
        }
    }

    static byte[] digest(String s)throws Exception{
        return MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
    }
    static String readToken(String code)throws Exception{
        StringBuilder token=new StringBuilder();
        for(byte b:digest("read:"+code))token.append(String.format("%02x",b&255));
        return token.toString();
    }
    static byte[] inflate(byte[] zipped)throws IOException{
        try(GZIPInputStream in=new GZIPInputStream(new ByteArrayInputStream(zipped))){
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            byte[] part=new byte[8192];
            for(int n;(n=in.read(part))!=-1;){
                if(out.size()+n>MAX_PLAIN)throw new IOException("Snapshot too large");
                out.write(part,0,n);
            }
            return out.toByteArray();
        }
    }
    static boolean isFresh(long published, long seen, long nowMs) {
        long age = nowMs - published;
        return published > 0 && age <= 45000 && age >= -45000 && nowMs - seen < 45000;
    }
    static void applyFreshness(JSONObject data, long nowMs) throws JSONException {
        if (!isFresh(data.optLong("published"), data.optLong("seen"), nowMs)) {
            data.put("online", false);
        }
    }
    static byte[] decryptBytes(String code, String ivB64, String dataB64, boolean compressed) throws Exception {
        Cipher aes=Cipher.getInstance("AES/GCM/NoPadding");
        aes.init(Cipher.DECRYPT_MODE,new SecretKeySpec(digest(code),"AES"),
            new GCMParameterSpec(128,Base64.getDecoder().decode(ivB64)));
        byte[] plain=aes.doFinal(Base64.getDecoder().decode(dataB64));
        return compressed ? inflate(plain) : plain;
    }
    static JSONObject open(String code,String response)throws Exception{
        JSONObject envelope=new JSONObject(response);
        byte[] plain=decryptBytes(code,envelope.getString("iv"),envelope.getString("data"),envelope.optInt("z")==1);
        JSONObject data=new JSONObject(new String(plain,StandardCharsets.UTF_8));
        applyFreshness(data, System.currentTimeMillis());
        return data;
    }
    static RawResponse get(String endpoint, String code, String ifNoneMatch) throws Exception {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(endpoint).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(7000);
            c.setReadTimeout(7000);
            c.setRequestProperty("Authorization", "Bearer " + readToken(code));
            if (ifNoneMatch != null && !ifNoneMatch.isEmpty()) {
                c.setRequestProperty("If-None-Match", ifNoneMatch);
            }
            int status = c.getResponseCode();
            if (status == 403) throw new AEADBadTagException("403");
            if (status == 304) return new RawResponse(304, c.getHeaderField("ETag"), null);
            if (status < 200 || status >= 300) throw new IOException("HTTP " + status);
            try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                StringBuilder body = new StringBuilder();
                String line;
                while ((line = r.readLine()) != null) body.append(line);
                return new RawResponse(status, c.getHeaderField("ETag"), body.toString());
            }
        } finally {
            if (c != null) c.disconnect();
        }
    }
    static SnapshotResult fetch(String endpoint, String code, String ifNoneMatch, JSONObject cached) throws Exception {
        boolean hasCache = cached != null && cached.has("published");
        String sendTag = hasCache && ifNoneMatch != null && !ifNoneMatch.isEmpty() ? ifNoneMatch : null;
        RawResponse res = get(endpoint, code, sendTag);
        if (res.status == 304) {
            if (!hasCache) throw new IOException("Unexpected 304 without cached snapshot");
            JSONObject copy = new JSONObject(cached.toString());
            applyFreshness(copy, System.currentTimeMillis());
            String nextTag = res.etag != null && !res.etag.isEmpty() ? res.etag : sendTag;
            return new SnapshotResult(copy, nextTag, true);
        }
        return new SnapshotResult(open(code, res.body), res.etag, false);
    }
}
