package app.cadence.partner;

import android.util.Base64;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.util.zip.GZIPInputStream;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONObject;

final class Relay {
    static final String URL="https://cadence.wisdumdum.com/status";
    /** Most a compressed snapshot may unpack to. The Mac sends at most 360,000 bytes. */
    static final int MAX_PLAIN=4<<20;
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
    static JSONObject open(String code,String response)throws Exception{
        JSONObject envelope=new JSONObject(response);
        Cipher aes=Cipher.getInstance("AES/GCM/NoPadding");
        aes.init(Cipher.DECRYPT_MODE,new SecretKeySpec(digest(code),"AES"),
            new GCMParameterSpec(128,Base64.decode(envelope.getString("iv"),Base64.DEFAULT)));
        byte[] plain=aes.doFinal(Base64.decode(envelope.getString("data"),Base64.DEFAULT));
        if(envelope.optInt("z")==1)plain=inflate(plain);
        JSONObject data=new JSONObject(new String(plain,StandardCharsets.UTF_8));
        long age=System.currentTimeMillis()-data.getLong("published");
        if(age>45000 || age< -45000 || System.currentTimeMillis()-data.optLong("seen")>=45000)
            data.put("online",false);
        return data;
    }
}
