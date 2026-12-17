package app.cadence.partner;

import android.content.*;
import android.database.*;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;

/** Expose only the verified APK to the Android package installer. */
public class UpdateProvider extends ContentProvider {
    static final Uri APK=Uri.parse("content://app.cadence.partner.update/Cadence.apk");
    static File file(Context context){return new File(context.getCacheDir(),"Cadence.apk");}
    public boolean onCreate(){return true;}
    public String getType(Uri uri){return "application/vnd.android.package-archive";}
    public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{
        if(!APK.equals(uri)||!"r".equals(mode))throw new FileNotFoundException();
        return ParcelFileDescriptor.open(file(getContext()),ParcelFileDescriptor.MODE_READ_ONLY);
    }
    public Cursor query(Uri uri,String[] projection,String selection,String[] args,String order){
        if(!APK.equals(uri))return null;
        MatrixCursor cursor=new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE});
        cursor.addRow(new Object[]{"Cadence.apk", file(getContext()).length()});
        return cursor;
    }
    public int update(Uri uri,ContentValues values,String selection,String[] args){throw new UnsupportedOperationException();}
    public int delete(Uri uri,String selection,String[] args){throw new UnsupportedOperationException();}
    public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
}
