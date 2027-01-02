/* FAKE android/configuration.h -- sandbox harness only. */
#ifndef FAKE_CONFIGURATION_H
#define FAKE_CONFIGURATION_H
#include <stdint.h>
struct AAssetManager;
struct AConfiguration;
typedef struct AConfiguration AConfiguration;
/* AConfiguration_new: platform test double for AConfiguration_new. */
AConfiguration *AConfiguration_new(void);
/* AConfiguration_delete: platform test double for
 * AConfiguration_delete. */
void AConfiguration_delete(AConfiguration *);
/* AConfiguration_fromAssetManager: platform test double for
 * AConfiguration_fromAssetManager. */
void AConfiguration_fromAssetManager(AConfiguration *,
                                    struct AAssetManager *);
/* AConfiguration_getDensity: platform test double for
 * AConfiguration_getDensity. */
int32_t AConfiguration_getDensity(AConfiguration *);
#endif
