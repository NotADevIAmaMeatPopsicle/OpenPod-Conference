package io.openpod.tv;

import android.app.AlertDialog;
import android.content.Context;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import android.os.SystemClock;
import android.text.InputFilter;
import android.text.InputType;
import android.util.Base64;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.Toast;

import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

final class SettingsPin {
    private static long nextAttempt;
    private static boolean prompting;

    private SettingsPin() {}

    private static AtomicFile pinFile(Context context) {
        return new AtomicFile(new File(context.getFilesDir(), "openpod-data/settings-pin"));
    }

    static boolean enabled(Context context) {
        return pinFile(context).getBaseFile().isFile();
    }

    static void authorize(Context context, Runnable authorized) {
        if (!enabled(context)) {
            authorized.run();
            return;
        }
        if (prompting) return;
        EditText field = pinField(context, "Settings PIN");
        AlertDialog dialog = new AlertDialog.Builder(context)
                .setTitle("Unlock room controls")
                .setView(field)
                .setPositiveButton("Unlock", null)
                .setNegativeButton("Cancel", null)
                .create();
        dialog.setOnDismissListener(ignored -> prompting = false);
        dialog.show();
        prompting = true;
        showKeyboard(dialog, field);
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            long now = SystemClock.elapsedRealtime();
            if (now < nextAttempt) {
                field.setError("Wait a moment before trying again");
                return;
            }
            if (!verify(context, field.getText().toString())) {
                nextAttempt = SystemClock.elapsedRealtime() + 2000;
                field.setText("");
                field.setError("Incorrect PIN");
                return;
            }
            nextAttempt = 0;
            dialog.dismiss();
            authorized.run();
        });
    }

    static void configure(Context context, Runnable onChanged) {
        authorize(context, () -> {
            EditText field = pinField(context, "New PIN");
            AlertDialog.Builder builder = new AlertDialog.Builder(context)
                    .setTitle("Settings PIN")
                    .setMessage("Enter 4 to 8 digits. Keep the PIN with the room administrator.")
                    .setView(field)
                    .setPositiveButton("Continue", null)
                    .setNegativeButton("Cancel", null);
            if (enabled(context)) builder.setNeutralButton("Remove PIN", (dialog, which) -> {
                AtomicFile file = pinFile(context);
                file.delete();
                if (enabled(context)) {
                    Toast.makeText(context, "Could not remove the settings PIN", Toast.LENGTH_SHORT).show();
                }
                onChanged.run();
            });
            AlertDialog dialog = builder.create();
            dialog.show();
            showKeyboard(dialog, field);
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
                String value = field.getText().toString();
                if (!value.matches("[0-9]{4,8}")) {
                    field.setError("Enter 4 to 8 digits");
                    return;
                }
                dialog.dismiss();
                confirm(context, value, onChanged);
            });
        });
    }

    private static void confirm(Context context, String pin, Runnable onChanged) {
        EditText field = pinField(context, "Repeat PIN");
        AlertDialog dialog = new AlertDialog.Builder(context)
                .setTitle("Confirm settings PIN")
                .setView(field)
                .setPositiveButton("Save PIN", null)
                .setNegativeButton("Cancel", null)
                .create();
        dialog.show();
        showKeyboard(dialog, field);
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            if (!pin.contentEquals(field.getText())) {
                field.setError("PINs do not match");
                return;
            }
            byte[] salt = new byte[16];
            new SecureRandom().nextBytes(salt);
            try {
                String encoded = Base64.encodeToString(salt, Base64.NO_WRAP) + ":"
                        + Base64.encodeToString(derive(pin, salt), Base64.NO_WRAP);
                save(context, encoded);
                dialog.dismiss();
                onChanged.run();
            } catch (GeneralSecurityException | IOException e) {
                Toast.makeText(context, "Could not save the settings PIN", Toast.LENGTH_SHORT).show();
            }
        });
    }

    private static boolean verify(Context context, String pin) {
        if (!pin.matches("[0-9]{4,8}")) return false;
        try {
            String[] saved = new String(pinFile(context).readFully(), StandardCharsets.UTF_8).split(":", 2);
            if (saved.length != 2) return false;
            return MessageDigest.isEqual(Base64.decode(saved[1], Base64.NO_WRAP),
                    derive(pin, Base64.decode(saved[0], Base64.NO_WRAP)));
        } catch (GeneralSecurityException | IOException | IllegalArgumentException e) {
            return false;
        }
    }

    private static void save(Context context, String encoded) throws IOException {
        AtomicFile file = pinFile(context);
        FileOutputStream output = file.startWrite();
        try {
            output.write(encoded.getBytes(StandardCharsets.UTF_8));
            file.finishWrite(output);
        } catch (IOException e) {
            file.failWrite(output);
            throw e;
        }
    }

    private static byte[] derive(String pin, byte[] salt) throws GeneralSecurityException {
        PBEKeySpec spec = new PBEKeySpec(pin.toCharArray(), salt, 120000, 256);
        try {
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } finally {
            spec.clearPassword();
        }
    }

    private static EditText pinField(Context context, String hint) {
        EditText field = new EditText(context);
        field.setSingleLine(true);
        field.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(8)});
        field.setHint(hint);
        return field;
    }

    private static void showKeyboard(AlertDialog dialog, EditText field) {
        field.requestFocus();
        if (dialog.getWindow() != null) {
            dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        }
    }
}
