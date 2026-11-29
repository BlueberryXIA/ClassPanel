package classpanel.blueberrycloud.xyz;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

public class ServerSetupActivity extends Activity {
    private EditText serverInput;
    private TextView errorText;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_server_setup);

        serverInput = findViewById(R.id.serverInput);
        errorText = findViewById(R.id.errorText);
        Button connectButton = findViewById(R.id.connectButton);

        String saved = ServerConfig.read(this);
        if (!TextUtils.isEmpty(saved)) {
            serverInput.setText(saved);
            serverInput.setSelection(serverInput.getText().length());
        }

        connectButton.setOnClickListener(v -> connect());
        serverInput.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO) {
                connect();
                return true;
            }
            return false;
        });
    }

    private void connect() {
        String normalized = ServerConfig.normalize(serverInput.getText().toString());
        if (normalized == null) {
            errorText.setText(R.string.setup_error);
            serverInput.requestFocus();
            return;
        }
        ServerConfig.save(this, normalized);
        setResult(RESULT_OK, new Intent().putExtra(ServerConfig.KEY_SERVER, normalized));
        finish();
    }
}
