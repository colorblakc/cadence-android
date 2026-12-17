package app.cadence.partner;

import android.util.Base64;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONObject;

final class Relay {
    static final String URL="https://cadence.wisdumdum.com/status";
    static byte[] digest(String s)throws Exception{
        return MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
    }
    static String readToken(String code)throws Exception{
        StringBuilder token=new StringBuilder();
        for(byte b:digest("read:"+code))token.append(String.format("%02x",b&255));
        return token.toString();
    }
    static JSONObject open(String code,String response)throws Exception{
        JSONObject envelope=new JSONObject(response);
        Cipher aes=Cipher.getInstance("AES/GCM/NoPadding");
        aes.init(Cipher.DECRYPT_MODE,new SecretKeySpec(digest(code),"AES"),
            new GCMParameterSpec(128,Base64.decode(envelope.getString("iv"),Base64.DEFAULT)));
        JSONObject data=new JSONObject(new String(aes.doFinal(Base64.decode(envelope.getString("data"),Base64.DEFAULT)),StandardCharsets.UTF_8));
        long age=System.currentTimeMillis()-data.getLong("published");
        if(age>45000 || age< -45000 || System.currentTimeMillis()-data.optLong("seen")>=45000)
            data.put("online",false);
        return data;
    }
}
