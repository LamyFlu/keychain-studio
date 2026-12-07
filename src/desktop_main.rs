#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
mod desktop;

fn main() {
    if let Err(error) = desktop::run() {
        #[cfg(target_os = "windows")]
        {
            #[link(name = "user32")]
            unsafe extern "system" {
                fn MessageBoxW(
                    hwnd: isize,
                    text: *const u16,
                    caption: *const u16,
                    style: u32,
                ) -> i32;
            }
            let text: Vec<u16> = error.encode_utf16().chain(Some(0)).collect();
            let title: Vec<u16> = "鑰匙圈工作室".encode_utf16().chain(Some(0)).collect();
            unsafe {
                MessageBoxW(0, text.as_ptr(), title.as_ptr(), 0x10);
            }
        }
        #[cfg(not(target_os = "windows"))]
        eprintln!("{error}");
        std::process::exit(1);
    }
}
