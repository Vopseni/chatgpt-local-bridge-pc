// Minimal Windows executable entry point for Chrome Native Messaging.
// Chrome launches the executable in the manifest and supplies the extension
// origin as argv[0] (plus --parent-window on Windows). This launcher validates
// that origin, then starts the existing Python host with fixed local paths.
// stdin/stdout/stderr are forwarded as raw bytes; stdout is never decorated.

using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading;

internal static class Program
{
    private static readonly object LogLock = new object();
    private static string DebugLogPath;

    private static void LogDebug(string message)
    {
        try
        {
            lock (LogLock)
            {
                File.AppendAllText(DebugLogPath,
                    DateTime.UtcNow.ToString("o") + " " + message + Environment.NewLine,
                    Encoding.UTF8);
            }
        }
        catch { }
    }

    private static int Main(string[] args)
    {
        try
        {
            string installDirectory = Path.GetDirectoryName(
                Assembly.GetExecutingAssembly().Location);
            DebugLogPath = Path.Combine(installDirectory, "launcher-debug.log");
            LogDebug("Launcher started. Args count=" + args.Length);
            string settingsPath = Path.Combine(installDirectory, "host-launcher.txt");
            string[] settings = File.ReadAllLines(settingsPath, Encoding.UTF8);

            if (settings.Length != 4 ||
                String.IsNullOrWhiteSpace(settings[0]) ||
                String.IsNullOrWhiteSpace(settings[1]) ||
                String.IsNullOrWhiteSpace(settings[2]) ||
                String.IsNullOrWhiteSpace(settings[3]))
            {
                WriteError("host-launcher.txt must contain Python, host script, host config, and extension ID.");
                return 2;
            }

            string expectedOrigin = "chrome-extension://" + settings[3] + "/";
            if (args.Length < 1 ||
                !String.Equals(args[0], expectedOrigin, StringComparison.Ordinal))
            {
                WriteError("The calling extension origin does not match the installed extension.");
                return 2;
            }

            string pythonPath = settings[0];
            string hostScript = settings[1];
            string hostConfig = settings[2];

            if (!File.Exists(pythonPath) ||
                !File.Exists(hostScript) ||
                !File.Exists(hostConfig))
            {
                WriteError("Python, host.py, or host-config.json is missing.");
                return 2;
            }

            ProcessStartInfo startInfo = new ProcessStartInfo();
            startInfo.FileName = pythonPath;
            startInfo.Arguments = QuoteArgument(hostScript) +
                " --config " + QuoteArgument(hostConfig);
            startInfo.UseShellExecute = false;
            startInfo.CreateNoWindow = true;
            startInfo.RedirectStandardInput = true;
            startInfo.RedirectStandardOutput = true;
            startInfo.RedirectStandardError = true;

            using (Process child = new Process())
            {
                child.StartInfo = startInfo;
                if (!child.Start())
                {
                    WriteError("Could not start the Python Native Messaging host.");
                    return 1;
                }

                LogDebug("Python process started. PID=" + child.Id);
                Stream chromeInput = Console.OpenStandardInput();
                Stream chromeOutput = Console.OpenStandardOutput();
                Stream chromeError = Console.OpenStandardError();

                // The input thread is background so a child that exits early
                // cannot keep the native host process alive waiting for Chrome.
                Thread inputThread = new Thread(delegate()
                {
                    try
                    {
                        byte[] buffer = new byte[4096];
                        int count;
                        while ((count = chromeInput.Read(buffer, 0, buffer.Length)) > 0)
                        {
                            child.StandardInput.BaseStream.Write(buffer, 0, count);
                            child.StandardInput.BaseStream.Flush();
                            LogDebug("stdin bytes forwarded=" + count);
                        }
                        LogDebug("Chrome stdin reached EOF.");
                    }
                    catch (Exception ex)
                    {
                        LogDebug("stdin forwarding failed: " + ex);
                        WriteError("stdin forwarding failed: " + ex.Message);
                    }
                    finally
                    {
                        try { child.StandardInput.Close(); }
                        catch { }
                    }
                });
                inputThread.IsBackground = true;

                Thread outputThread = new Thread(delegate()
                {
                    try
                    {
                        byte[] buffer = new byte[4096];
                        int count;
                        while ((count = child.StandardOutput.BaseStream.Read(buffer, 0, buffer.Length)) > 0)
                        {
                            chromeOutput.Write(buffer, 0, count);
                            chromeOutput.Flush();
                            LogDebug("stdout bytes forwarded=" + count);
                        }
                        LogDebug("Python stdout reached EOF.");
                    }
                    catch (Exception ex)
                    {
                        WriteError("stdout forwarding failed: " + ex.Message);
                    }
                });

                Thread errorThread = new Thread(delegate()
                {
                    try
                    {
                        byte[] buffer = new byte[4096];
                        int count;
                        while ((count = child.StandardError.BaseStream.Read(buffer, 0, buffer.Length)) > 0)
                        {
                            chromeError.Write(buffer, 0, count);
                            chromeError.Flush();
                            LogDebug("stderr bytes forwarded=" + count);
                        }
                        LogDebug("Python stderr reached EOF.");
                    }
                    catch (Exception ex)
                    {
                        WriteError("stderr forwarding failed: " + ex.Message);
                    }
                });

                inputThread.Start();
                outputThread.Start();
                errorThread.Start();

                child.WaitForExit();
                outputThread.Join();
                errorThread.Join();
                LogDebug("Python exited. ExitCode=" + child.ExitCode);
                return child.ExitCode;
            }
        }
        catch (Exception ex)
        {
            WriteError(ex.GetType().Name + ": " + ex.Message);
            return 1;
        }
    }

    private static string QuoteArgument(string value)
    {
        StringBuilder quoted = new StringBuilder();
        quoted.Append('"');
        int backslashes = 0;

        foreach (char character in value)
        {
            if (character == '\\')
            {
                backslashes++;
            }
            else if (character == '"')
            {
                quoted.Append('\\', backslashes * 2 + 1);
                quoted.Append('"');
                backslashes = 0;
            }
            else
            {
                quoted.Append('\\', backslashes);
                backslashes = 0;
                quoted.Append(character);
            }
        }

        quoted.Append('\\', backslashes * 2);
        quoted.Append('"');
        return quoted.ToString();
    }

    private static void WriteError(string message)
    {
        try
        {
            byte[] bytes = Encoding.UTF8.GetBytes(
                "CLB Native Host launcher: " + message + Environment.NewLine);
            Stream error = Console.OpenStandardError();
            error.Write(bytes, 0, bytes.Length);
            error.Flush();
        }
        catch
        {
            // Never allow diagnostics to corrupt the Native Messaging stdout.
        }
    }
}
