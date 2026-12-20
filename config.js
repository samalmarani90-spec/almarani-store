(() => {
  const values = window.ENV || {};
  window.APP_CONFIG = Object.freeze({
    supabaseUrl: values.SUPABASE_URL || "",
    supabaseAnonKey: values.SUPABASE_ANON_KEY || "",
    cloudinaryCloudName: values.CLOUDINARY_CLOUD_NAME || "",
    cloudinaryUploadPreset: values.CLOUDINARY_UPLOAD_PRESET || ""
  });
})();
